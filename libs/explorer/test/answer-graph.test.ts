import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { answerGraph, DEFAULT_NODE_LIMIT, neighbourhood, resultsOf, searchGraph, type Cell, type CellRow, type RunResult } from '../src/index.js';

/** Real answers of the engine host (`fixtures/capture.mjs`), so what is tested is what the host sends. */
const runs = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'runs.json'), 'utf8')) as Record<string, { statement: string; result: Extract<RunResult, { rows: unknown }> }>;
const cellsOf = (name: string): readonly CellRow[] => runs[name]!.result.cells!;

const person = (iid: string): Cell => ({ kind: 'entity', type: 'person', iid });
const company = (iid: string): Cell => ({ kind: 'entity', type: 'company', iid });
const employment = (iid: string): Cell => ({ kind: 'relation', type: 'employment', iid });
const role = (label: string): Cell => ({ kind: 'type', label });
const attribute = (type: string, value: string): Cell => ({ kind: 'attribute', type, value });

describe('the nodes', () => {
  it('has one node for each entity, relation and attribute the answer holds, with its kind', () => {
    const { nodes } = answerGraph([...cellsOf('read'), ...cellsOf('relation')]);
    expect(nodes.map((node) => [node.kind, node.type, node.label])).toEqual([
      ['entity', 'person', 'person'],
      ['attribute', 'name', 'Ada'],
      ['relation', 'employment', 'employment'],
      ['entity', 'company', 'company'],
    ]);
  });

  it('carries a thing’s iid, which pins it, and an attribute’s value and no iid', () => {
    const { nodes } = answerGraph(cellsOf('read'));
    expect(nodes[0]).toMatchObject({ id: '0x1e0000000000000001', iid: '0x1e0000000000000001' });
    expect(nodes[1]).toEqual({ id: 'attribute:name:Ada', kind: 'attribute', type: 'name', label: 'Ada', value: 'Ada' });
    expect(nodes[1]!.iid).toBeUndefined();
  });

  it('draws a thing once however many rows it is in', () => {
    const { nodes } = answerGraph(cellsOf('relation'));
    expect(nodes.filter((node) => node.kind === 'relation')).toHaveLength(1);
    expect(nodes).toHaveLength(3);
  });

  it('keys an attribute by its type and its value: the same value of two types is two nodes, the same of one type is one', () => {
    const { nodes } = answerGraph([{ a: attribute('name', 'Ada') }, { a: attribute('nick', 'Ada') }, { a: attribute('name', 'Ada') }]);
    expect(nodes.map((node) => node.id)).toEqual(['attribute:name:Ada', 'attribute:nick:Ada']);
  });

  it('draws nothing for what is not a thing: a count, a type, a fetch', () => {
    expect(answerGraph(cellsOf('reduce')).nodes).toEqual([]);
    expect(answerGraph([{ t: { kind: 'type', label: 'person' }, v: { kind: 'value', valueType: 'integer', value: '1' } }]).nodes).toEqual([]);
  });
});

describe('the edges: only what a row says', () => {
  it('draws a links edge from the relation to each player, labelled with the role', () => {
    const { edges } = answerGraph(cellsOf('relation'));
    expect(edges.map((edge) => [edge.kind, edge.label])).toEqual([
      ['links', 'employee'],
      ['links', 'employer'],
    ]);
    expect(edges.every((edge) => edge.source === '0x1f0000000000000003')).toBe(true);
    expect(edges.map((edge) => edge.target)).toEqual(['0x1e0000000000000001', '0x1e0000000000000002']);
  });

  it('draws a has edge from the only thing in a row to its attributes', () => {
    const { edges } = answerGraph(cellsOf('read'));
    expect(edges).toEqual([{ id: 'has:0x1e0000000000000001>attribute:name:Ada', source: '0x1e0000000000000001', target: 'attribute:name:Ada', kind: 'has' }]);
  });

  it('draws no has edge when a row has two things, because the answer does not say who owns the attribute', () => {
    const { nodes, edges } = answerGraph([{ p: person('0x1'), c: company('0x2'), n: attribute('name', 'Ada') }]);
    expect(nodes).toHaveLength(3);
    expect(edges).toEqual([]);
  });

  it('draws no links edge when it cannot tell which role belongs to which relation', () => {
    const rows: CellRow[] = [{ e: employment('0x9'), a: role('employment:employee'), b: role('employment:employer'), p: person('0x1') }];
    expect(answerGraph(rows).edges).toEqual([]);
    expect(answerGraph([{ e: employment('0x9'), f: employment('0x8'), a: role('employment:employee'), p: person('0x1') }]).edges).toEqual([]);
  });

  it('names a role by its own name, not by the relation it belongs to', () => {
    const { edges } = answerGraph([{ e: employment('0x9'), r: role('employment:employee'), p: person('0x1') }]);
    expect(edges[0]!.label).toBe('employee');
  });

  it('draws an edge once however many rows state it', () => {
    const row: CellRow = { e: employment('0x9'), r: role('employment:employee'), p: person('0x1') };
    expect(answerGraph([row, row]).edges).toHaveLength(1);
  });

  it('gives every edge ends that are nodes', () => {
    const { nodes, edges } = answerGraph([...cellsOf('read'), ...cellsOf('relation')]);
    const ids = new Set(nodes.map((node) => node.id));
    for (const edge of edges) expect([ids.has(edge.source), ids.has(edge.target)], edge.id).toEqual([true, true]);
  });
});

describe('the bound', () => {
  const many: CellRow[] = Array.from({ length: 12 }, (_, i) => ({ p: person(`0x${i.toString(16).padStart(2, '0')}`), n: attribute('name', `p${i}`) }));

  it('draws at most the limit and counts what it did not draw', () => {
    const graph = answerGraph(many, { nodeLimit: 10 });
    expect(graph.nodes).toHaveLength(10);
    expect(graph.hiddenNodes).toBe(14);
  });

  it('never leaves an edge ending on a node it did not draw', () => {
    const graph = answerGraph(many, { nodeLimit: 3 });
    const drawn = new Set(graph.nodes.map((node) => node.id));
    expect(graph.edges.length).toBeGreaterThan(0);
    for (const edge of graph.edges) expect([drawn.has(edge.source), drawn.has(edge.target)]).toEqual([true, true]);
  });

  it('draws everything under the default limit', () => {
    expect(DEFAULT_NODE_LIMIT).toBe(500);
    expect(answerGraph(many).hiddenNodes).toBe(0);
  });

  it('says in the Log how many nodes the Graph did not draw', () => {
    const result: RunResult = { kind: 'rows', rows: many.map(() => ({})), cells: many, diagnostics: [] };
    const model = resultsOf('match …', result, { nodeLimit: 10 });
    expect(model.graph?.hiddenNodes).toBe(14);
    expect(model.log.at(-1)).toBe('14 node(s) not drawn: the Graph shows 10.');
  });
});

describe('the Graph in a run’s results', () => {
  it('is there for an answer that holds things, and not for one that does not', () => {
    expect(resultsOf(runs['read']!.statement, runs['read']!.result).graph?.nodes).toHaveLength(2);
    expect(resultsOf(runs['reduce']!.statement, runs['reduce']!.result).graph).toBeUndefined();
    expect(resultsOf(runs['empty']!.statement, runs['empty']!.result).graph).toBeUndefined();
    expect(resultsOf(runs['refused']!.statement, runs['refused']!.result as unknown as RunResult).graph).toBeUndefined();
  });
});

describe('the neighbourhood of a node', () => {
  const graph = answerGraph([...cellsOf('relation'), { p: person('0x1e0000000000000001'), n: attribute('name', 'Ada') }]);

  it('is the node, the nodes one edge away, and the edges between', () => {
    const focus = neighbourhood(graph, '0x1f0000000000000003');
    expect(focus.reason).toBe('select');
    expect([...focus.nodes].sort()).toEqual(['0x1e0000000000000001', '0x1e0000000000000002', '0x1f0000000000000003']);
    expect(focus.edges).toHaveLength(2);
  });

  it('does not reach past one edge', () => {
    const focus = neighbourhood(graph, '0x1e0000000000000002');
    expect([...focus.nodes].sort()).toEqual(['0x1e0000000000000002', '0x1f0000000000000003']);
    expect(focus.edges).toHaveLength(1);
  });

  it('is empty for a node that is not in the graph', () => {
    expect(neighbourhood(graph, '0xdead')).toEqual({ reason: 'select', id: '0xdead', nodes: [], edges: [] });
  });
});

describe('searching a graph', () => {
  const graph = answerGraph([...cellsOf('relation'), { p: person('0x1e0000000000000001'), n: attribute('name', 'Ada') }]);

  it('finds a node by value, ignoring case', () => {
    expect(searchGraph(graph, 'aDa').nodes).toEqual(['attribute:name:Ada']);
  });

  it('finds nodes by type, by label and by iid', () => {
    expect(searchGraph(graph, 'company').nodes).toEqual(['0x1e0000000000000002']);
    expect(searchGraph(graph, 'employment').nodes).toEqual(['0x1f0000000000000003']);
    expect([...searchGraph(graph, '0x1e00000000000000').nodes].sort()).toEqual(['0x1e0000000000000001', '0x1e0000000000000002']);
  });

  it('includes the edges between the matches', () => {
    const focus = searchGraph(graph, 'person');
    expect(focus.nodes).toEqual(['0x1e0000000000000001']);
    expect(focus.edges).toEqual([]);
    expect(searchGraph(graph, '0x1').edges.length).toBeGreaterThan(0);
  });

  it('matches nothing for blank text or for text that is not there', () => {
    expect(searchGraph(graph, '   ').nodes).toEqual([]);
    expect(searchGraph(graph, 'zzz').nodes).toEqual([]);
  });
});
