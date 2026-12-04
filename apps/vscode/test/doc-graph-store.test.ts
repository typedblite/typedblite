import { describe, expect, it } from 'vitest';

import { READ_OPERATIONS, describeRead, firstProjectRoot, readOnly, readStore, type DocEdge, type DocNode, type GraphSummary, type ReadOperation, type StoreReader } from '../src/doc-graph/store';

interface Fake {
  readonly documents?: number;
  readonly graphs?: readonly GraphSummary[];
  readonly nodes?: readonly DocNode[];
  readonly edges?: readonly DocEdge[];
}

/** A data store that answers the four reads the way the real one pages them: id order, a slice, and the whole as `total`. */
function fake(contents: Fake): { read: StoreReader; calls: { operation: string; input: Record<string, unknown> }[] } {
  const calls: { operation: string; input: Record<string, unknown> }[] = [];
  const slice = <T>(all: readonly T[], input: Record<string, unknown>) => {
    const limit = (input['limit'] as number | undefined) ?? 100;
    const offset = (input['offset'] as number | undefined) ?? 0;
    return { slice: all.slice(offset, offset + limit), total: all.length, limit, offset };
  };
  const read = (async (operation: ReadOperation, input: Record<string, unknown> = {}) => {
    calls.push({ operation, input });
    if (operation === 'document.list') return { documents: [], total: contents.documents ?? 0, limit: 1, offset: 0 };
    if (operation === 'graph.list') {
      const { slice: graphs, ...rest } = slice(contents.graphs ?? [], input);
      return { graphs, ...rest };
    }
    if (operation === 'graph.node.list') {
      const { slice: nodes, ...rest } = slice(contents.nodes ?? [], input);
      return { nodes, ...rest };
    }
    const { slice: edges, ...rest } = slice(contents.edges ?? [], input);
    return { edges, ...rest };
  }) as StoreReader;
  return { read, calls };
}

const DOCS: GraphSummary = { graphId: 'acme:documentation', graphName: 'Documentation' };
const node = (id: string, kind = 'note'): DocNode => ({ nodeId: id, label: id.toUpperCase(), facets: [{ name: 'kind', value: kind }] });
const edge = (from: string, to: string, label = 'links-to'): DocEdge => ({ edgeId: `${from}|${label}|${to}`, sourceNodeId: from, targetNodeId: to, label });

describe('readStore', () => {
  it('reads the Documentation graph as the store holds it', async () => {
    const { read } = fake({ documents: 3, graphs: [DOCS], nodes: [node('a', 'adr'), node('b'), node('c', 'a-kind-nobody-has-heard-of')], edges: [edge('a', 'b'), edge('b', 'c', 'amends')] });
    const result = await readStore(read, { nodeLimit: 500 });
    expect(result.state).toBe('read');
    expect(result.graph).toEqual(DOCS);
    expect(result.nodes.map((n) => n.nodeId)).toEqual(['a', 'b', 'c']);
    // A kind the explorer has never heard of is passed on as it is, not dropped or renamed (invariant 2).
    expect(result.nodes[2]?.facets).toEqual([{ name: 'kind', value: 'a-kind-nobody-has-heard-of' }]);
    expect(result.edges.map((e) => e.label)).toEqual(['links-to', 'amends']);
    expect(result).toMatchObject({ documents: 3, totalNodes: 3, undrawnNodes: 0, totalEdges: 2, undrawnEdges: 0 });
  });

  it('calls only queries, and never anything else (invariant 1)', async () => {
    const { read, calls } = fake({ documents: 1, graphs: [DOCS], nodes: [node('a')], edges: [] });
    await readStore(read, { nodeLimit: 10 });
    expect(new Set(calls.map((call) => call.operation))).toEqual(new Set(['document.list', 'graph.list', 'graph.node.list', 'graph.edge.list']));
    for (const call of calls) expect(READ_OPERATIONS as readonly string[]).toContain(call.operation);
  });

  it('caps the nodes at the limit, the first by id, and says how many it did not read', async () => {
    const nodes = Array.from({ length: 12 }, (_, i) => node(`n${String(i).padStart(2, '0')}`));
    const { read, calls } = fake({ documents: 12, graphs: [DOCS], nodes, edges: [] });
    const result = await readStore(read, { nodeLimit: 5, pageSize: 2 });
    expect(result.nodes.map((n) => n.nodeId)).toEqual(['n00', 'n01', 'n02', 'n03', 'n04']);
    expect(result).toMatchObject({ totalNodes: 12, undrawnNodes: 7 });
    // It paged, and it never asked for more than it would keep.
    const asked = calls.filter((call) => call.operation === 'graph.node.list').map((call) => call.input);
    expect(asked).toEqual([
      { 'graph-id': DOCS.graphId, limit: 2, offset: 0 },
      { 'graph-id': DOCS.graphId, limit: 2, offset: 2 },
      { 'graph-id': DOCS.graphId, limit: 1, offset: 4 },
    ]);
  });

  it('keeps only the edges between the nodes it read, and counts the rest', async () => {
    const nodes = [node('a'), node('b'), node('c'), node('d')];
    const { read } = fake({ documents: 4, graphs: [DOCS], nodes, edges: [edge('a', 'b'), edge('b', 'c'), edge('c', 'd'), edge('a', 'd')] });
    const result = await readStore(read, { nodeLimit: 2, pageSize: 3 });
    expect(result.nodes.map((n) => n.nodeId)).toEqual(['a', 'b']);
    expect(result.edges.map((e) => e.edgeId)).toEqual(['a|links-to|b']);
    expect(result).toMatchObject({ totalEdges: 4, undrawnEdges: 3 });
  });

  it('pages through the graph list to find the Documentation graph', async () => {
    const others = Array.from({ length: 7 }, (_, i): GraphSummary => ({ graphId: `a-${i}`, graphName: `Other ${i}` }));
    const { read, calls } = fake({ documents: 1, graphs: [...others, DOCS], nodes: [node('a')], edges: [] });
    const result = await readStore(read, { nodeLimit: 10, pageSize: 3 });
    expect(result.graph).toEqual(DOCS);
    expect(result.graphs).toHaveLength(8);
    expect(calls.filter((call) => call.operation === 'graph.list')).toHaveLength(3);
  });

  it('says so when the store has no documents, and reads nothing else', async () => {
    const { read, calls } = fake({ documents: 0 });
    const result = await readStore(read, { nodeLimit: 10 });
    expect(result).toMatchObject({ state: 'no-documents', documents: 0, nodes: [], edges: [], graphs: [] });
    expect(calls.map((call) => call.operation)).toEqual(['document.list', 'graph.list']);
  });

  it('reads another graph by id, and falls back to the Documentation graph when the id is not in the store', async () => {
    const deps: GraphSummary = { graphId: 'acme:deps', graphName: 'Deps' };
    const { read } = fake({ documents: 1, graphs: [DOCS, deps], nodes: [node('a')] });
    expect((await readStore(read, { nodeLimit: 5, graphId: deps.graphId })).graph).toEqual(deps);
    expect((await readStore(read, { nodeLimit: 5, graphId: 'gone' })).graph).toEqual(DOCS);
    expect((await readStore(read, { nodeLimit: 5 })).graphs).toEqual([DOCS, deps]);
  });

  it('reads the Documentation graph before any other when none is asked for, and any graph when it is the only one', async () => {
    const aaa: GraphSummary = { graphId: 'aaa', graphName: 'Aaa' };
    const { read } = fake({ documents: 1, graphs: [aaa, DOCS] });
    expect((await readStore(read, { nodeLimit: 5 })).graph).toEqual(DOCS);
    expect((await readStore(fake({ documents: 0, graphs: [aaa] }).read, { nodeLimit: 5 })).graph).toEqual(aaa);
  });

  it('reads nodes and edges in as few requests as the graph allows, since each costs the whole graph', async () => {
    const { read, calls } = fake({ documents: 1, graphs: [DOCS], nodes: [node('a'), node('b')], edges: [edge('a', 'b')] });
    await readStore(read, { nodeLimit: 5000 });
    expect(calls.filter((call) => call.operation === 'graph.node.list')).toEqual([{ operation: 'graph.node.list', input: { 'graph-id': DOCS.graphId, limit: 5000, offset: 0 } }]);
    expect(calls.filter((call) => call.operation === 'graph.edge.list')).toEqual([{ operation: 'graph.edge.list', input: { 'graph-id': DOCS.graphId, limit: 10000, offset: 0 } }]);
  });

  it('says so when there are documents and no graph at all', async () => {
    const result = await readStore(fake({ documents: 2 }).read, { nodeLimit: 10 });
    expect(result).toMatchObject({ state: 'no-documentation-graph', documents: 2, graphs: [], nodes: [] });
    expect(result.graph).toBeUndefined();
  });

  it('reads a graph with no facets at all, and an empty graph', async () => {
    const bare: DocNode = { nodeId: 'a', label: 'A' };
    expect((await readStore(fake({ documents: 1, graphs: [DOCS], nodes: [bare] }).read, { nodeLimit: 5 })).nodes).toEqual([bare]);
    expect(await readStore(fake({ documents: 1, graphs: [DOCS] }).read, { nodeLimit: 5 })).toMatchObject({ state: 'read', nodes: [], totalNodes: 0 });
  });

  it('stops when the store answers an empty page though it promised more, instead of looping', async () => {
    const read = (async (operation: ReadOperation) => {
      if (operation === 'document.list') return { total: 1 };
      if (operation === 'graph.list') return { graphs: [DOCS], total: 1, limit: 100, offset: 0 };
      return operation === 'graph.node.list' ? { nodes: [], total: 99, limit: 5, offset: 0 } : { edges: [], total: 0, limit: 5, offset: 0 };
    }) as StoreReader;
    expect(await readStore(read, { nodeLimit: 5 })).toMatchObject({ nodes: [], totalNodes: 99, undrawnNodes: 99 });
  });

  it('refuses a node limit that is not a positive whole number', async () => {
    for (const nodeLimit of [0, -1, 1.5]) await expect(readStore(fake({}).read, { nodeLimit })).rejects.toThrow(/positive whole number/);
  });
});

describe('readOnly', () => {
  it('lets the four reads through and refuses a command, by name, before anything is sent', async () => {
    const sent: string[] = [];
    const read = readOnly(async (operation) => {
      sent.push(operation);
      return {};
    });
    for (const operation of READ_OPERATIONS) await read(operation);
    for (const command of ['documentation.ingest', 'document.add', 'graph.node.add', 'graph.edge.delete']) {
      await expect((read as unknown as (operation: string) => Promise<unknown>)(command)).rejects.toThrow(`'${command}' is not one of`);
    }
    expect(sent).toEqual([...READ_OPERATIONS]);
  });
});

describe('firstProjectRoot', () => {
  it('is the first folder that is a project, in the order given, or nothing', async () => {
    const projects = new Set(['/b', '/c']);
    const asked: string[] = [];
    const isProject = async (root: string) => (asked.push(root), projects.has(root));
    expect(await firstProjectRoot(['/a', '/b', '/c'], isProject)).toBe('/b');
    expect(asked).toEqual(['/a', '/b']);
    expect(await firstProjectRoot(['/x', '/y'], isProject)).toBeUndefined();
    expect(await firstProjectRoot([], isProject)).toBeUndefined();
  });
});

describe('describeRead', () => {
  const base = { documents: 0, graphs: [], nodes: [], edges: [], totalNodes: 0, undrawnNodes: 0, totalEdges: 0, undrawnEdges: 0 } as const;
  it('says an empty store is empty, and what to do', () => {
    expect(describeRead('acme', { ...base, state: 'no-documents' })).toEqual({ text: '$(type-hierarchy) acme · no documents', tooltip: 'This store has no documents. Run Ingest documentation to fill it.' });
  });
  it('says there are documents and no Documentation graph', () => {
    expect(describeRead('acme', { ...base, documents: 1, state: 'no-documentation-graph' }).tooltip).toBe('1 document, but no graph named Documentation. Run Ingest documentation.');
  });
  it('counts what was read, and what the node limit left out', () => {
    const read = { ...base, state: 'read' as const, documents: 130, graph: DOCS, nodes: [node('a')], edges: [], totalNodes: 130, undrawnNodes: 129, totalEdges: 463 };
    expect(describeRead('acme', read)).toEqual({
      text: '$(type-hierarchy) acme · 130 documents',
      tooltip: 'acme:documentation: 1 node and 0 edges read of 130 and 463, 129 not read (the node limit).',
    });
  });
});
