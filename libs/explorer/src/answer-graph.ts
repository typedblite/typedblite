import type { Cell, CellRow } from './host-types.js';

/**
 * An answer as a graph, from the structured cells the host sends (ADR-017 D4) and nothing else. Pure: no `vscode`, no DOM.
 *
 * 🔴 **An edge is drawn only when the answer says it.** The explorer cannot read a statement to learn what `has` or `links` it asked
 * for (that is TypeQLite, and TypeQLite is the host's: the feature's invariant 5), so it draws an edge only where one row states it:
 *
 * - **links**: a row with one relation, one role (a `type` cell written `relation:role`) and other things gives a `links` edge from
 *   the relation to each of them, labelled with the role. This is what `links ($r: $x)` answers, one row per player.
 * - **has**: a row with exactly one thing and some attributes gives a `has` edge from the thing to each attribute. With two things in
 *   a row the answer does not say who owns the attribute, so the attribute is drawn and joined to neither.
 *
 * An expansion (Phase 05) asks about one pinned node, so it knows the owner and can say every edge.
 */

export type AnswerNodeKind = 'entity' | 'relation' | 'attribute';
export type AnswerEdgeKind = 'has' | 'links';

export interface AnswerNode {
  /** A thing's iid, so `match $x iid …` pins it. An attribute has no iid (ADR-006): its id is `attribute:<type>:<value>`. */
  readonly id: string;
  readonly kind: AnswerNodeKind;
  readonly type: string;
  /** What is drawn: a thing's type, an attribute's value. */
  readonly label: string;
  readonly iid?: string;
  readonly value?: string;
}

export interface AnswerEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly kind: AnswerEdgeKind;
  /** A `links` edge's role name (`employee`). */
  readonly label?: string;
}

export interface AnswerGraph {
  readonly nodes: readonly AnswerNode[];
  readonly edges: readonly AnswerEdge[];
  /** Nodes the answer holds and the graph does not draw, because of the bound. Reported, never silent (invariant 4). */
  readonly hiddenNodes: number;
}

export interface AnswerGraphOptions {
  readonly nodeLimit?: number;
}

/** The most nodes the Graph view draws. A webview that draws thousands of nodes is a frozen editor. */
export const DEFAULT_NODE_LIMIT = 500;

type Thing = Extract<Cell, { kind: 'entity' | 'relation' }>;
type Attribute = Extract<Cell, { kind: 'attribute' }>;

const attributeId = (cell: Attribute): string => `attribute:${cell.type}:${cell.value}`;
/** The role's own name: `employment:employee` is `employee`. */
const roleName = (label: string): string => label.slice(label.lastIndexOf(':') + 1);

export function answerGraph(rows: readonly CellRow[], options: AnswerGraphOptions = {}): AnswerGraph {
  const limit = options.nodeLimit ?? DEFAULT_NODE_LIMIT;
  const nodes = new Map<string, AnswerNode>();
  const edges = new Map<string, AnswerEdge>();
  const addThing = (cell: Thing): string => {
    if (!nodes.has(cell.iid)) nodes.set(cell.iid, { id: cell.iid, kind: cell.kind, type: cell.type, label: cell.type, iid: cell.iid });
    return cell.iid;
  };
  const addAttribute = (cell: Attribute): string => {
    const id = attributeId(cell);
    if (!nodes.has(id)) nodes.set(id, { id, kind: 'attribute', type: cell.type, label: cell.value, value: cell.value });
    return id;
  };
  const addEdge = (kind: AnswerEdgeKind, source: string, target: string, label?: string): void => {
    const id = `${kind}:${source}>${target}${label === undefined ? '' : `:${label}`}`;
    if (!edges.has(id)) edges.set(id, { id, source, target, kind, ...(label === undefined ? {} : { label }) });
  };

  for (const row of rows) {
    const cells = Object.values(row);
    const things = cells.filter((cell): cell is Thing => cell.kind === 'entity' || cell.kind === 'relation');
    const attributes = cells.filter((cell): cell is Attribute => cell.kind === 'attribute');
    const roles = cells.filter((cell): cell is Extract<Cell, { kind: 'type' }> => cell.kind === 'type' && cell.label.includes(':'));
    const thingIds = things.map(addThing);
    const attributeIds = attributes.map(addAttribute);

    const relations = things.filter((cell) => cell.kind === 'relation');
    if (relations.length === 1 && roles.length === 1) {
      const relation = relations[0]!.iid;
      for (const player of thingIds) if (player !== relation) addEdge('links', relation, player, roleName(roles[0]!.label));
    }
    if (things.length === 1) for (const attribute of attributeIds) addEdge('has', thingIds[0]!, attribute);
  }

  const all = [...nodes.values()];
  const drawn = all.slice(0, limit);
  const kept = new Set(drawn.map((node) => node.id));
  return {
    nodes: drawn,
    edges: [...edges.values()].filter((edge) => kept.has(edge.source) && kept.has(edge.target)),
    hiddenNodes: all.length - drawn.length,
  };
}

/** What the Graph view highlights: a clicked node's neighbourhood, or a search's matches. */
export interface GraphFocus {
  readonly reason: 'select' | 'search';
  /** The node clicked (`select`). */
  readonly id?: string;
  /** The text searched for (`search`). */
  readonly query?: string;
  readonly nodes: readonly string[];
  readonly edges: readonly string[];
}

/** A node, the nodes one edge away, and the edges between them and it. An unknown id has no neighbourhood. */
export function neighbourhood(graph: AnswerGraph, id: string): GraphFocus {
  if (!graph.nodes.some((node) => node.id === id)) return { reason: 'select', id, nodes: [], edges: [] };
  const incident = graph.edges.filter((edge) => edge.source === id || edge.target === id);
  const nodes = new Set([id, ...incident.flatMap((edge) => [edge.source, edge.target])]);
  return { reason: 'select', id, nodes: [...nodes], edges: incident.map((edge) => edge.id) };
}

/** The nodes whose iid, value, type or label contains the text, ignoring case. Blank text matches nothing. */
export function searchGraph(graph: AnswerGraph, text: string): GraphFocus {
  const query = text.trim().toLowerCase();
  if (query === '') return { reason: 'search', query: text, nodes: [], edges: [] };
  const matches = graph.nodes.filter((node) => [node.iid, node.value, node.type, node.label].some((field) => field?.toLowerCase().includes(query) === true));
  const ids = new Set(matches.map((node) => node.id));
  return { reason: 'search', query: text, nodes: [...ids], edges: graph.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)).map((edge) => edge.id) };
}
