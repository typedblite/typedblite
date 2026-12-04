/**
 * Reading a data store for the doc-graph explorer (feature doc-graph-explorer, Phase 01, ADR-018).
 *
 * 🔴 **Read-only** (feature invariant 1). The reader takes the *name* of an operation, and only the queries below are accepted: a
 * command cannot be sent through it, by its type and again at run time. The ingest is its own command; this offers it and never runs it.
 *
 * 🔴 **The extension never defines the model** (invariant 2). A node's kind and facets arrive as the data store holds them and are
 * passed on as they are, whatever they are called.
 *
 * 🔴 **Bounded** (invariant 3). At most `nodeLimit` nodes are read, the first by id (ADR-018 D6, the baseline), and the read says how
 * many it did not read. Edges are paged by their own id, not by endpoint, so they are all scanned and only those between the nodes
 * that were read are kept: that scan is the cost of D6 until the edge list can be asked for a node's edges. It is what Phase 04 measures.
 */

/** The only operations this reads through. Every one is a query: none writes. */
export const READ_OPERATIONS = ['document.list', 'document.get', 'document.search', 'graph.list', 'graph.node.list', 'graph.edge.list'] as const;
export type ReadOperation = (typeof READ_OPERATIONS)[number];

/** One operation's data, for a store that is already chosen. */
export type StoreReader = <T>(operation: ReadOperation, input?: Record<string, unknown>) => Promise<T>;

/** The graph the ingest writes: its name (ADR-016 D7). Its id is `<namespace>:documentation`. */
export const DOCUMENTATION_GRAPH_NAME = 'Documentation';

export interface GraphSummary {
  readonly graphId: string;
  readonly graphName: string;
}
export interface NodeFacet {
  readonly name: string;
  readonly value: string;
}
export interface DocNode {
  readonly nodeId: string;
  readonly label: string;
  readonly facets?: readonly NodeFacet[];
  readonly revision?: string;
}
export interface DocEdge {
  readonly edgeId: string;
  readonly sourceNodeId: string;
  readonly targetNodeId: string;
  readonly label?: string;
}

/**
 * What a read found.
 * - `no-documents`: the store holds no document, so there is nothing to draw and the ingest is offered.
 * - `no-documentation-graph`: it holds documents but no graph named Documentation (the ingest has not run, or the graphs are others).
 * - `read`: the Documentation graph was read, up to the cap.
 */
export type ReadState = 'no-documents' | 'no-documentation-graph' | 'read';

export interface StoreRead {
  readonly state: ReadState;
  /** Documents in the document store. */
  readonly documents: number;
  /** Every graph the store holds, so a later phase can offer another. */
  readonly graphs: readonly GraphSummary[];
  /** The graph that was read, when `state` is `read`. */
  readonly graph?: GraphSummary;
  readonly nodes: readonly DocNode[];
  readonly edges: readonly DocEdge[];
  /** Nodes the graph holds, and how many of them were not read because of the cap. */
  readonly totalNodes: number;
  readonly undrawnNodes: number;
  /** Edges the graph holds, and how many were not kept because an end of them is a node that was not read. */
  readonly totalEdges: number;
  readonly undrawnEdges: number;
}

export interface ReadOptions {
  /** The most nodes to read. */
  readonly nodeLimit: number;
  /** Items per request. Default {@link PAGE_SIZE}. */
  readonly pageSize?: number;
}

export const PAGE_SIZE = 500;

type Paged<K extends string, T> = { readonly total: number; readonly limit: number; readonly offset: number } & { readonly [P in K]: readonly T[] };

/** Every page of a listing, until `total` is reached or `max` items are held. */
async function pages<K extends string, T>(read: (offset: number, limit: number) => Promise<Paged<K, T>>, key: K, max: number, pageSize: number): Promise<{ items: T[]; total: number }> {
  const items: T[] = [];
  let total = 0;
  while (items.length < max) {
    const page = await read(items.length, Math.min(pageSize, max - items.length));
    total = page.total;
    const got = page[key] as readonly T[];
    items.push(...got);
    // A short page, or none, means there is no more; `total` can move while we read, and must not loop us.
    if (got.length === 0 || items.length >= total) break;
  }
  return { items, total };
}

/** Read a store: how many documents it holds, its graphs, and the Documentation graph's nodes and edges, bounded. */
export async function readStore(read: StoreReader, options: ReadOptions): Promise<StoreRead> {
  if (!Number.isInteger(options.nodeLimit) || options.nodeLimit <= 0) throw new RangeError(`nodeLimit must be a positive whole number; received ${options.nodeLimit}`);
  const pageSize = options.pageSize ?? PAGE_SIZE;
  const empty = { graphs: [], nodes: [], edges: [], totalNodes: 0, undrawnNodes: 0, totalEdges: 0, undrawnEdges: 0 };

  const { total: documents } = await read<{ total: number }>('document.list', { limit: 1 });
  if (documents === 0) return { state: 'no-documents', documents, ...empty };

  const listed = await pages((offset, limit) => read<Paged<'graphs', GraphSummary>>('graph.list', { limit, offset }), 'graphs', Number.MAX_SAFE_INTEGER, pageSize);
  const graphs = listed.items.map(({ graphId, graphName }) => ({ graphId, graphName }));
  // The first by id, as `graph.list` orders them: with several namespaces the choice is stable.
  const graph = graphs.find((candidate) => candidate.graphName === DOCUMENTATION_GRAPH_NAME);
  if (graph === undefined) return { state: 'no-documentation-graph', documents, ...empty, graphs };

  const nodePages = await pages((offset, limit) => read<Paged<'nodes', DocNode>>('graph.node.list', { 'graph-id': graph.graphId, limit, offset }), 'nodes', options.nodeLimit, pageSize);
  const kept = new Set(nodePages.items.map((node) => node.nodeId));
  const edgePages = await pages((offset, limit) => read<Paged<'edges', DocEdge>>('graph.edge.list', { 'graph-id': graph.graphId, limit, offset }), 'edges', Number.MAX_SAFE_INTEGER, pageSize);
  const edges = edgePages.items.filter((edge) => kept.has(edge.sourceNodeId) && kept.has(edge.targetNodeId));

  return {
    state: 'read',
    documents,
    graphs,
    graph,
    nodes: nodePages.items,
    edges,
    totalNodes: nodePages.total,
    undrawnNodes: Math.max(0, nodePages.total - nodePages.items.length),
    totalEdges: edgePages.total,
    undrawnEdges: edgePages.items.length - edges.length,
  };
}

/** Wrap a caller so that only {@link READ_OPERATIONS} get through, whatever the types said. */
export function readOnly(call: (operation: string, input?: Record<string, unknown>) => Promise<unknown>): StoreReader {
  return (async (operation: string, input?: Record<string, unknown>) => {
    if (!(READ_OPERATIONS as readonly string[]).includes(operation)) throw new Error(`The doc-graph explorer only reads: '${operation}' is not one of ${READ_OPERATIONS.join(', ')}.`);
    return call(operation, input);
  }) as StoreReader;
}

/** The first of `roots` that `isProject` says is a project, or nothing (ADR-018 D5). */
export async function firstProjectRoot(roots: readonly string[], isProject: (root: string) => Promise<boolean>): Promise<string | undefined> {
  for (const root of roots) if (await isProject(root)) return root;
  return undefined;
}

/** The status bar's words for a read: a short text and a longer tooltip. */
export function describeRead(project: string, read: StoreRead): { text: string; tooltip: string } {
  const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
  if (read.state === 'no-documents') return { text: `$(type-hierarchy) ${project} · no documents`, tooltip: 'This store has no documents. Run Ingest documentation to fill it.' };
  if (read.state === 'no-documentation-graph') return { text: `$(type-hierarchy) ${project} · no Documentation graph`, tooltip: `${plural(read.documents, 'document')}, but no graph named Documentation. Run Ingest documentation.` };
  const undrawn = read.undrawnNodes > 0 ? `, ${read.undrawnNodes} not read (the node limit)` : '';
  return {
    text: `$(type-hierarchy) ${project} · ${plural(read.documents, 'document')}`,
    tooltip: `${read.graph?.graphId}: ${plural(read.nodes.length, 'node')} and ${plural(read.edges.length, 'edge')} read of ${read.totalNodes} and ${read.totalEdges}${undrawn}.`,
  };
}
