import type { GraphModel } from './model.js';

/**
 * One document as the panel's detail pane shows it: its facets, and the documents it links to and is linked from, each with the edge's
 * label so a user can follow it. Pure, and only over what was read: an edge to a document that is not drawn is not here (the model
 * dropped it, and says how many in its notices), and the detail never reads again.
 */
export interface Neighbour {
  readonly id: string;
  readonly title: string;
  /** The edge's label, if it has one. */
  readonly label?: string;
}
export interface Detail {
  readonly id: string;
  readonly title: string;
  readonly kind?: string;
  readonly facets: readonly { readonly name: string; readonly value: string }[];
  readonly outgoing: readonly Neighbour[];
  readonly incoming: readonly Neighbour[];
}

export function detailOf(model: GraphModel, id: string): Detail | undefined {
  const node = model.nodes.find((candidate) => candidate.id === id);
  if (node === undefined) return undefined;
  const titles = new Map(model.nodes.map((n) => [n.id, n.label]));
  const neighbour = (other: string, label: string | undefined): Neighbour => ({ id: other, title: titles.get(other) ?? other, ...(label === undefined ? {} : { label }) });
  return {
    id: node.id,
    title: node.label,
    ...(node.kind === undefined ? {} : { kind: node.kind }),
    facets: node.facets,
    outgoing: model.edges.filter((edge) => edge.source === id).map((edge) => neighbour(edge.target, edge.label)),
    incoming: model.edges.filter((edge) => edge.target === id).map((edge) => neighbour(edge.source, edge.label)),
  };
}
