import type { SchemaSnapshot } from './host-types.js';

/**
 * The schema as the explorer shows it, from the host's `schema.get` and nothing else (ADR-017 D1). Pure: no `vscode`, no DOM.
 *
 * 🔴 **Declared edges only** (ADR-017 D6). Every edge below is one fact the snapshot lists; an `owns` a subtype would inherit from
 * its parent is not drawn, because the snapshot does not list it, and this never works it out. Working out inheritance would be
 * defining TypeQLite in the extension (the feature's invariant 5).
 */

export type SchemaNodeKind = 'entity' | 'relation' | 'attribute' | 'role';
export type SchemaEdgeKind = 'sub' | 'owns' | 'relates' | 'plays';

export interface SchemaNode {
  /** The type's name; a role's is `relation:role`, which no type name can be. */
  readonly id: string;
  /** What is drawn: the type's name, or the role's own name. */
  readonly label: string;
  readonly kind: SchemaNodeKind;
  /** An attribute's value type. */
  readonly valueType?: string;
  /** The annotations set on it, as written (`@abstract`). */
  readonly annotations: readonly string[];
}

export interface SchemaEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly kind: SchemaEdgeKind;
  /** The annotations set on this ownership, as written (`@key`). */
  readonly annotations: readonly string[];
}

export interface SchemaGraph {
  readonly nodes: readonly SchemaNode[];
  readonly edges: readonly SchemaEdge[];
}

const annotationsOf = (snapshot: SchemaSnapshot, subject: string): string[] => snapshot.annotations.filter((entry) => entry.subject === subject).map((entry) => entry.text);

/** The graph of a snapshot: a node for each type, attribute and role, an edge for each declared `sub`, `owns`, `relates` and `plays`. */
export function schemaGraph(snapshot: SchemaSnapshot): SchemaGraph {
  const relations = new Set(snapshot.relations);
  const valueTypes = new Map(snapshot.valueTypes.map((entry) => [entry.attribute, entry.valueType]));
  const nodes: SchemaNode[] = [
    ...snapshot.types.map((type): SchemaNode => ({ id: type, label: type, kind: relations.has(type) ? 'relation' : 'entity', annotations: annotationsOf(snapshot, type) })),
    ...snapshot.attributes.map((attribute): SchemaNode => {
      const valueType = valueTypes.get(attribute);
      return { id: attribute, label: attribute, kind: 'attribute', ...(valueType === undefined ? {} : { valueType }), annotations: annotationsOf(snapshot, attribute) };
    }),
    ...snapshot.roles.map((entry): SchemaNode => ({ id: `${entry.relation}:${entry.role}`, label: entry.role, kind: 'role', annotations: annotationsOf(snapshot, `${entry.relation}:${entry.role}`) })),
  ];
  const edge = (kind: SchemaEdgeKind, source: string, target: string, annotations: readonly string[] = []): SchemaEdge => ({ id: `${kind}:${source}>${target}`, source, target, kind, annotations });
  const edges: SchemaEdge[] = [
    ...snapshot.parents.map((entry) => edge('sub', entry.type, entry.parent)),
    ...snapshot.owns.map((entry) => edge('owns', entry.owner, entry.attribute, annotationsOf(snapshot, `${entry.owner}/owns/${entry.attribute}`))),
    ...snapshot.roles.map((entry) => edge('relates', entry.relation, `${entry.relation}:${entry.role}`)),
    ...snapshot.plays.map((entry) => edge('plays', entry.player, entry.role)),
  ];
  return { nodes, edges };
}

export type SchemaTreeKind = 'group' | SchemaNodeKind | 'owns' | 'plays';

export interface SchemaTreeItem {
  /** Unique in the tree, so a view can keep an item's expansion across a refresh. */
  readonly id: string;
  readonly label: string;
  readonly kind: SchemaTreeKind;
  /** What follows the label: a value type, annotations, the role a `plays` names. */
  readonly description?: string;
  readonly children: readonly SchemaTreeItem[];
}

const describe = (parts: readonly (string | undefined)[]): string | undefined => {
  const text = parts.filter((part): part is string => part !== undefined && part !== '').join(' ');
  return text === '' ? undefined : text;
};

/**
 * The tree of a snapshot: entities, relations and attributes as groups; a subtype under its parent; and under each type what it
 * declares: the attributes it `owns`, the roles it `relates`, the roles it `plays`. Nothing inherited is listed.
 */
export function schemaTree(snapshot: SchemaSnapshot): SchemaTreeItem[] {
  const graph = schemaGraph(snapshot);
  const byKind = (kind: SchemaNodeKind) => graph.nodes.filter((node) => node.kind === kind);
  const parentOf = new Map(snapshot.parents.map((entry) => [entry.type, entry.parent]));

  const typeItem = (node: SchemaNode, siblings: readonly SchemaNode[], path: string): SchemaTreeItem => {
    const id = `${path}/${node.id}`;
    const subtypes = siblings.filter((other) => parentOf.get(other.id) === node.id).map((other) => typeItem(other, siblings, id));
    const owns = graph.edges.filter((entry) => entry.kind === 'owns' && entry.source === node.id).map((entry): SchemaTreeItem => {
      const attribute = graph.nodes.find((candidate) => candidate.id === entry.target);
      return { id: `${id}/owns/${entry.target}`, label: entry.target, kind: 'owns', description: describe([attribute?.valueType, ...entry.annotations]), children: [] };
    });
    const roles = graph.edges.filter((entry) => entry.kind === 'relates' && entry.source === node.id).map((entry): SchemaTreeItem => {
      const role = graph.nodes.find((candidate) => candidate.id === entry.target)!;
      return { id: `${id}/relates/${role.label}`, label: role.label, kind: 'role', description: describe(['relates', ...role.annotations]), children: [] };
    });
    const plays = graph.edges.filter((entry) => entry.kind === 'plays' && entry.source === node.id).map((entry): SchemaTreeItem => ({ id: `${id}/plays/${entry.target}`, label: entry.target, kind: 'plays', description: 'plays', children: [] }));
    return { id, label: node.label, kind: node.kind, description: describe([node.valueType, ...node.annotations]), children: [...subtypes, ...owns, ...roles, ...plays] };
  };

  const group = (kind: 'entity' | 'relation' | 'attribute', label: string): SchemaTreeItem[] => {
    const members = byKind(kind);
    if (members.length === 0) return [];
    const roots = members.filter((node) => !members.some((other) => other.id === parentOf.get(node.id)));
    return [{ id: kind, label, kind: 'group', description: String(members.length), children: roots.map((node) => typeItem(node, members, kind)) }];
  };
  return [...group('entity', 'Entities'), ...group('relation', 'Relations'), ...group('attribute', 'Attributes')];
}
