import { facetOptions, type FacetOption } from './facets.js';
import type { DocNode, ReadState, StoreRead } from './store.js';

/**
 * What the Doc-Graph panel draws, from what the store read (feature doc-graph-explorer, Phase 02). Pure: no `vscode`, no DOM.
 *
 * 🔴 **The explorer defines no kinds** (feature invariant 2). A node's kind is its `kind` facet, as the store holds it, and its colour
 * comes from where the kind falls among the kinds this graph holds, so a kind nobody has heard of is coloured like any other. A node with
 * no `kind` facet, and a graph with no facets at all, are drawn in a neutral colour and are never dropped.
 */

/** The facet the ingest writes a document's kind into. The only facet name this reads; every other is passed on as it is. */
export const KIND_FACET = 'kind';

/** Mid-tone colours that read on a light and on a dark editor. A graph with more kinds than colours reuses them in order. */
export const PALETTE: readonly string[] = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#b07aa1', '#76b7b2', '#edc948', '#9c755f', '#ff9da7', '#86bc86'];
/** For a node with no kind. */
export const NEUTRAL_COLOR = '#8a8a8a';

export interface ModelNode {
  readonly id: string;
  /** The document's title, as the store holds it. */
  readonly label: string;
  /** The `kind` facet, or nothing. */
  readonly kind?: string;
  readonly color: string;
  readonly facets: readonly { readonly name: string; readonly value: string }[];
}
export interface ModelEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly label?: string;
}
export interface LegendEntry {
  /** The kind, or nothing for the nodes that have none. */
  readonly kind?: string;
  readonly color: string;
  readonly count: number;
}

export interface GraphModel {
  readonly state: ReadState;
  readonly project: string;
  /** The graph's id, when one was read. */
  readonly graphId?: string;
  /** Every graph in the store, to pick another from. */
  readonly graphs: readonly { readonly graphId: string; readonly graphName: string }[];
  readonly nodes: readonly ModelNode[];
  readonly edges: readonly ModelEdge[];
  readonly legend: readonly LegendEntry[];
  /** The facets the drawn nodes carry, to filter by. Empty when nothing is drawn. */
  readonly facets: readonly FacetOption[];
  /** What was not drawn and why, and what an empty panel should say. Plain text: the panel never sets it as markup. */
  readonly notices: readonly string[];
  readonly totals: { readonly nodes: number; readonly edges: number; readonly undrawnNodes: number; readonly undrawnEdges: number };
}

/** The most nodes `cose`, the readable force layout, is given: it is superlinear (1.5 s at 500, 5.8 s at 1,000, 25 s at 2,000: Phase 04). */
export const COSE_LIMIT = 500;

/** The layout for a graph of this many nodes: `cose` while it is quick, `breadthfirst` after (0.7 s at 5,000). Both run once, unanimated. */
export const layoutFor = (nodeCount: number): 'cose' | 'breadthfirst' => (nodeCount <= COSE_LIMIT ? 'cose' : 'breadthfirst');

export const kindOf = (node: DocNode): string | undefined => node.facets?.find((facet) => facet.name === KIND_FACET)?.value;

/** Each kind's colour: its place among the graph's kinds in alphabetical order, so no two of the first ten share one and the same graph is always coloured the same. */
export function colorsFor(kinds: Iterable<string>): ReadonlyMap<string, string> {
  return new Map([...new Set(kinds)].sort().map((kind, index) => [kind, PALETTE[index % PALETTE.length]!]));
}

const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

export function graphModel(project: string, read: StoreRead): GraphModel {
  const totals = { nodes: read.totalNodes, edges: read.totalEdges, undrawnNodes: read.undrawnNodes, undrawnEdges: read.undrawnEdges };
  if (read.state === 'no-documents') return { state: read.state, project, nodes: [], edges: [], graphs: read.graphs, legend: [], facets: [], notices: ['This store has no documents. Run Ingest documentation to fill it.'], totals };
  if (read.state === 'no-documentation-graph') return { state: read.state, project, nodes: [], edges: [], graphs: read.graphs, legend: [], facets: [], notices: [`${plural(read.documents, 'document')}, but no graph named Documentation. Run Ingest documentation.`], totals };

  const colors = colorsFor(read.nodes.flatMap((node) => kindOf(node) ?? []));
  const nodes = read.nodes.map((node): ModelNode => {
    const kind = kindOf(node);
    return { id: node.nodeId, label: node.label, ...(kind === undefined ? {} : { kind }), color: kind === undefined ? NEUTRAL_COLOR : colors.get(kind)!, facets: (node.facets ?? []).map(({ name, value }) => ({ name, value })) };
  });
  const counts = new Map<string | undefined, number>();
  for (const node of nodes) counts.set(node.kind, (counts.get(node.kind) ?? 0) + 1);
  // The kinds by how many documents hold them, then by name; the nodes with no kind last.
  const legend = [...counts]
    .map(([kind, count]): LegendEntry => ({ ...(kind === undefined ? {} : { kind }), color: kind === undefined ? NEUTRAL_COLOR : colors.get(kind)!, count }))
    .sort((a, b) => (a.kind === undefined ? 1 : b.kind === undefined ? -1 : b.count - a.count || a.kind.localeCompare(b.kind)));

  const notices: string[] = [];
  if (read.undrawnNodes > 0) notices.push(`${plural(nodes.length, 'document')} drawn of ${read.totalNodes.toLocaleString('en-US')}: ${read.undrawnNodes.toLocaleString('en-US')} not drawn (the node limit).`);
  if (read.undrawnEdges > 0) notices.push(`${plural(read.undrawnEdges, 'link')} to a document that is not drawn, so not drawn either.`);
  if (nodes.length === 0) notices.push(`The ${read.graph?.graphName ?? ''} graph has no nodes.`.replace('The  ', 'The '));

  return {
    state: 'read',
    project,
    ...(read.graph === undefined ? {} : { graphId: read.graph.graphId }),
    graphs: read.graphs,
    nodes,
    edges: read.edges.map((edge): ModelEdge => ({ id: edge.edgeId, source: edge.sourceNodeId, target: edge.targetNodeId, ...(edge.label === undefined ? {} : { label: edge.label }) })),
    legend,
    facets: facetOptions(nodes),
    notices,
    totals,
  };
}
