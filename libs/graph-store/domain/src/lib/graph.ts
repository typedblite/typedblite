import type { ExecutionDiagnostic } from '@typedblite/persistence-domain';

/**
 * The GraphStore bounded context's model.
 *
 * One of the three sibling contexts a DataStore product would compose — GraphStore, DocumentStore,
 * FileStore — and deliberately **only** this one for now. See the feature doc's guardrail: this
 * feature needs a consumer, not a product.
 */

/** A named graph. `graphId` is the `@key`, and therefore the identity replication agrees on. */
export interface Graph {
  readonly graphId: string;
  readonly graphName: string;
}

/** One piece of optional metadata on a node, stored as `name:value`. The same shape a document's facet has, owned here so this context depends on no other. */
export interface NodeFacet {
  readonly name: string;
  readonly value: string;
}

/**
 * A node within a graph. Its own `@key`, because nodes replicate independently of their graph.
 *
 * `facets` and `revision` are **optional on input and absent on a node stored before they existed** (ADR-016 D8), so an old node reads
 * exactly as it always did. The graph learns nothing about what they mean: a projection puts a document's facets and the revision it
 * was drawn from here, and anything else may use them for something else.
 */
export interface GraphNode {
  readonly nodeId: string;
  readonly graphId: string;
  readonly label: string;
  readonly facets?: readonly NodeFacet[];
  readonly revision?: string;
}

/**
 * A directed edge, modelled as a TypeQLite relation.
 *
 * 🔴 Edges exist in this model on purpose: a relation exercises role players, and the canonical
 * encoding resolves those to *entity ids* rather than local row ids. Without an edge, replication
 * would only ever be tested against flat entities and the role path would go unproven.
 */
export interface GraphEdge {
  readonly edgeId: string;
  readonly sourceNodeId: string;
  readonly targetNodeId: string;
  /** What the relation is (`extends`, `links-to`). Optional, and absent on an edge stored before labels existed. */
  readonly label?: string;
}

/** A graph as the listing shows it. */
export type GraphSummary = Graph;

export const DEFAULT_GRAPH_LIST_LIMIT = 100;

export interface GraphListCriteria {
  /** A positive whole number. Default {@link DEFAULT_GRAPH_LIST_LIMIT}. */
  readonly limit?: number;
  /** Zero or a positive whole number. Default 0. */
  readonly offset?: number;
}

/** What a page of a graph's nodes or edges asks for. The same bounds as {@link GraphListCriteria}. */
export type GraphPageCriteria = GraphListCriteria;

/** A page of a graph's nodes in node-id order, with `total` the number of nodes the graph holds. */
export interface GraphNodePage {
  readonly nodes: readonly GraphNode[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

/** A page of a graph's edges in edge-id order, with `total` the number of edges the graph holds. */
export interface GraphEdgePage {
  readonly edges: readonly GraphEdge[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

/** A page of graphs in id order, with `total` the number of graphs the store holds. */
export interface GraphListResult {
  readonly graphs: readonly GraphSummary[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

/**
 * The tool exit code a transport reports when an operation was **refused** rather than broken.
 *
 * 🔴 The value is `TOOL_EXIT_CODES.conflict`, duplicated rather than imported: this is a `type:domain`
 * package, and depending on the tooling runtime to name a number would point the dependency the
 * wrong way. `CqrsToolRuntime` reads `error.exitCode` when an error carries one, and defaults to
 * `failure` when it does not — so this is the domain saying "refused", not the domain knowing about
 * transports.
 */
const REFUSED = 3;

export class GraphStoreError extends Error {
  public constructor(
    message: string,
    /** Reported as `error.code`, so a caller can branch on it rather than on the message. */
    public readonly code = 'graph-store-error',
    /** Omitted unless the domain knows the operation was refused rather than broken. */
    public readonly exitCode?: number,
  ) {
    super(message);
    this.name = 'GraphStoreError';
  }
}

/** `graph.node.update` names a node nothing holds. Refused rather than treated as an add: a caller that meant to change a node and mistyped its id must hear it. */
export class NodeNotFoundError extends GraphStoreError {
  public constructor(nodeId: string) {
    super(
      `No node with id "${nodeId}" is stored, so there is nothing to update. Use graph.node.add to create it.`,
      'node-not-found',
      REFUSED,
    );
    this.name = 'NodeNotFoundError';
  }
}

/** `graph.edge.delete` names an edge nothing holds. */
export class EdgeNotFoundError extends GraphStoreError {
  public constructor(edgeId: string) {
    super(`No edge with id "${edgeId}" is stored, so there is nothing to delete.`, 'edge-not-found', REFUSED);
    this.name = 'EdgeNotFoundError';
  }
}

/** A graph already holds this id — the same refusal, for the sibling context. */
export class DuplicateGraphError extends GraphStoreError {
  public constructor(graphId: string) {
    super(
      `A graph with id "${graphId}" already exists.`,
      'duplicate-graph',
      REFUSED,
    );
    this.name = 'DuplicateGraphError';
  }
}

/**
 * A write, and what the engine reported about executing it — ADR-004.
 *
 * 🔴 **Returned, not emitted.** The engine has no dependency on the events domain; the handler
 * that already publishes a `DomainEvent` decides whether these belong in a payload. A caller that
 * ignores the diagnostics is unaffected, which is why the field is additive and why anything that
 * must *not* be ignored is still a thrown error.
 */
export interface WriteOutcome {
  readonly diagnostics: readonly ExecutionDiagnostic[];
}

/** Published when a node is added, carrying what the engine reported while writing it. */
export class GraphNodeAddedEvent {
  public constructor(
    public readonly nodeId: string,
    public readonly graphId: string,
    public readonly diagnostics: readonly ExecutionDiagnostic[],
  ) {}
}

/** The port. Infrastructure implements it; nothing in this layer knows about SQLite or TypeQLite. */
export abstract class GraphRepository {
  abstract createGraph(graph: Graph): Promise<void>;
  abstract addNode(node: GraphNode): Promise<WriteOutcome>;
  abstract connect(edge: GraphEdge): Promise<void>;
  abstract findGraph(graphId: string): Promise<Graph | undefined>;
  /**
   * Replace a stored node's label, facets and revision in **one transaction**, leaving every edge that touches it alone. Never
   * partly: a failure leaves the old node, and so does a process killed part-way (measured, Phase 03). Refuses an id nothing holds
   * with `NodeNotFoundError`.
   */
  abstract updateNode(node: GraphNode): Promise<void>;
  abstract nodesOf(graphId: string): Promise<readonly GraphNode[]>;
  abstract edgesOf(graphId: string): Promise<readonly GraphEdge[]>;
  /** A page of the graph's nodes in node-id order. A graph nothing holds is an empty page with a total of 0. */
  abstract nodePage(graphId: string, criteria: GraphPageCriteria): Promise<GraphNodePage>;
  /** A page of the graph's edges in edge-id order. A graph nothing holds is an empty page with a total of 0. */
  abstract edgePage(graphId: string, criteria: GraphPageCriteria): Promise<GraphEdgePage>;
  /** Page through the graphs, in id order. */
  abstract listGraphs(criteria: GraphListCriteria): Promise<GraphListResult>;
  /**
   * Remove a node **and every edge that touches it**, outgoing and incoming, in one transaction. (Until Phase 03 it left the edges
   * behind: a plain delete of the node row leaves the edge rows stored, readable by id and wired to nothing.) A node nothing holds is
   * not an error.
   */
  abstract deleteNode(nodeId: string): Promise<void>;
  /** Remove one edge by id and nothing else. Refuses an id nothing holds with `EdgeNotFoundError`. */
  abstract deleteEdge(edgeId: string): Promise<void>;
}

export function assertGraphIsWellFormed(graph: Graph): void {
  if (!graph.graphId.trim()) {
    throw new GraphStoreError('A graph needs a graph-id — it is the key replication agrees on.');
  }
  if (!graph.graphName.trim()) {
    throw new GraphStoreError(`Graph "${graph.graphId}" needs a name.`);
  }
}

/**
 * Lower-cased and trimmed, name and value both, as a document's facets are: a facet is read by exact match, so a case that differs would
 * make a value unqueryable rather than wrong. A name has no `:`, which separates it from the value in storage.
 */
export function normaliseNodeFacet(facet: NodeFacet): NodeFacet {
  const name = facet.name.trim().toLowerCase();
  const value = facet.value.trim().toLowerCase();
  if (!name) throw new GraphStoreError('A facet needs a name.');
  if (name.includes(':')) {
    throw new GraphStoreError(`Facet name "${facet.name}" contains ':', which separates name from value in storage.`);
  }
  return { name, value };
}

/** `name:value`, the single string a `node-facet` attribute holds. */
export function nodeFacetToAttribute(facet: NodeFacet): string {
  const { name, value } = normaliseNodeFacet(facet);
  return `${name}:${value}`;
}

export function nodeFacetFromAttribute(attribute: string): NodeFacet {
  const separator = attribute.indexOf(':');
  if (separator < 0) throw new GraphStoreError(`Stored facet "${attribute}" has no ':' separating name from value.`);
  return { name: attribute.slice(0, separator), value: attribute.slice(separator + 1) };
}

/** The node with its facets normalised and de-duplicated, in a stable order, so what is stored and what is compared are one form. */
export function normalisedNode(node: GraphNode): GraphNode {
  const seen = new Set<string>();
  const facets: NodeFacet[] = [];
  for (const facet of node.facets ?? []) {
    const clean = normaliseNodeFacet(facet);
    const attribute = `${clean.name}:${clean.value}`;
    if (seen.has(attribute)) continue;
    seen.add(attribute);
    facets.push(clean);
  }
  facets.sort((a, b) => (nodeFacetToAttribute(a) < nodeFacetToAttribute(b) ? -1 : 1));
  return { ...node, ...(node.facets ? { facets } : {}) };
}

export function assertNodeIsWellFormed(node: GraphNode): void {
  if (!node.nodeId.trim()) throw new GraphStoreError('A node needs a node-id — it is the key replication agrees on.');
  if (node.revision !== undefined && !node.revision.trim()) {
    throw new GraphStoreError(`Node "${node.nodeId}" has a blank revision: leave it out instead.`);
  }
}

export function assertEdgeIsWellFormed(edge: GraphEdge): void {
  if (edge.label !== undefined && !edge.label.trim()) {
    throw new GraphStoreError(`Edge "${edge.edgeId}" has a blank label: leave it out instead.`);
  }
  if (edge.sourceNodeId === edge.targetNodeId) {
    throw new GraphStoreError(
      `Edge "${edge.edgeId}" connects node "${edge.sourceNodeId}" to itself.`,
    );
  }
}
