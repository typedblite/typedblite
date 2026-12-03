import type { AnswerGraph, AnswerNode } from './answer-graph.js';

/**
 * Exploring from a node: the TypeQLite each expansion runs, and how its answer joins the graph already drawn. Pure: no `vscode`, no DOM.
 *
 * Every expansion is a query the user could have typed (ADR-017 D1, D5): it is shown in the Log, it is a read, and it always has a
 * `limit`. Each selects exactly the variables that let `answerGraph` state its edges (a thing and its attribute; a relation, a role and
 * a player), so an expansion needs no graph builder of its own.
 */

/** What to load. `links` is a relation's players; `relations` is the relations a thing plays in; `attributes` is what it owns. */
export type ExpansionWhat = 'attributes' | 'relations' | 'links';
/** For this node (pinned by its iid), or for every node of its type (by the type, bounded by the same limit). */
export type ExpansionScope = 'node' | 'type';

export interface ExpansionChoice {
  readonly label: string;
  readonly what: ExpansionWhat;
  readonly scope: ExpansionScope;
}

/** What the engine gives for an iid and for a type's label. Anything else is refused and never put into a statement. */
const IID = /^0x[0-9a-f]+$/;
const LABEL = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** A type's name as a label a statement may carry, or `undefined`. */
export const safeLabel = (label: string): string | undefined => (LABEL.test(label) ? label : undefined);

const isThing = (node: AnswerNode): boolean => node.kind === 'entity' || node.kind === 'relation';

/** What a node offers on its context menu: nothing for an attribute (it is a value), `links` only for a relation. */
export function expansionChoices(node: AnswerNode): ExpansionChoice[] {
  if (!isThing(node)) return [];
  const choices: ExpansionChoice[] = [
    { label: 'Load attributes', what: 'attributes', scope: 'node' },
    { label: 'Load relations it plays in', what: 'relations', scope: 'node' },
  ];
  if (node.kind === 'relation') choices.push({ label: 'Load links (its players)', what: 'links', scope: 'node' });
  choices.push({ label: `Load attributes of every ${node.type}`, what: 'attributes', scope: 'type' });
  choices.push({ label: `Load relations of every ${node.type}`, what: 'relations', scope: 'type' });
  if (node.kind === 'relation') choices.push({ label: `Load links of every ${node.type}`, what: 'links', scope: 'type' });
  return choices;
}

export type ExpansionQuery = { readonly statement: string; readonly limit: number } | { readonly refused: string };

/**
 * The statement for one expansion. It asks for `limit + 1` rows, so a caller can tell that more exist without reading them all, and
 * shows only `limit`. An iid or a type label that is not what the engine gives is refused: this never builds a statement from text it
 * does not recognise.
 */
export function expansionQuery(node: AnswerNode, what: ExpansionWhat, scope: ExpansionScope, limit: number): ExpansionQuery {
  if (!isThing(node)) return { refused: 'An attribute has nothing to expand: it is a value.' };
  if (what === 'links' && node.kind !== 'relation') return { refused: 'Only a relation has players to load.' };
  const label = safeLabel(node.type);
  if (scope === 'type' && label === undefined) return { refused: `The type name '${node.type}' is not one a statement can carry.` };
  const iid = node.iid ?? '';
  if (scope === 'node' && !IID.test(iid)) return { refused: `'${iid}' is not an iid.` };
  const pin = scope === 'node' ? `iid ${iid}` : `isa ${label}`;
  const bound = `limit ${Math.max(1, Math.floor(limit)) + 1};`;
  switch (what) {
    case 'attributes':
      return { statement: `match $x ${pin}; $x has $a; select $x, $a; ${bound}`, limit };
    case 'relations':
      return { statement: `match $x ${pin}; $r links ($role: $x); select $x, $r, $role; ${bound}`, limit };
    case 'links':
      return { statement: `match $r ${pin}; $r links ($role: $p); select $r, $role, $p; ${bound}`, limit };
  }
}

/** The instances of a type, as a statement to run like any other: with a limit, a read. */
export function browseStatement(type: string, limit: number): string | undefined {
  const label = safeLabel(type);
  return label === undefined ? undefined : `match $x isa ${label}; select $x; limit ${Math.max(1, Math.floor(limit))};`;
}

/**
 * The graph with an expansion's nodes and edges added: the union by id, so a node already drawn is not drawn twice, and the bound
 * kept. Nodes past the bound are counted with the ones already not drawn, so what was left out is never silent (invariant 4).
 */
export function mergeGraphs(base: AnswerGraph, added: AnswerGraph, nodeLimit: number): AnswerGraph {
  const nodes = new Map(base.nodes.map((node) => [node.id, node]));
  for (const node of added.nodes) if (!nodes.has(node.id)) nodes.set(node.id, node);
  const all = [...nodes.values()];
  const drawn = all.slice(0, nodeLimit);
  const kept = new Set(drawn.map((node) => node.id));
  const edges = new Map(base.edges.map((edge) => [edge.id, edge]));
  for (const edge of added.edges) if (!edges.has(edge.id)) edges.set(edge.id, edge);
  return {
    nodes: drawn,
    edges: [...edges.values()].filter((edge) => kept.has(edge.source) && kept.has(edge.target)),
    hiddenNodes: base.hiddenNodes + added.hiddenNodes + (all.length - drawn.length),
  };
}
