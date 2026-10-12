import type { ExecutionDiagnostic } from '@lean-agile-os/persistence-domain';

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

/** A node within a graph. Its own `@key`, because nodes replicate independently of their graph. */
export interface GraphNode {
  readonly nodeId: string;
  readonly graphId: string;
  readonly label: string;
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
 * A write, and what the engine reported about executing it — ADR-021.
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
  abstract nodesOf(graphId: string): Promise<readonly GraphNode[]>;
  abstract edgesOf(graphId: string): Promise<readonly GraphEdge[]>;
  abstract deleteNode(nodeId: string): Promise<void>;
}

export function assertGraphIsWellFormed(graph: Graph): void {
  if (!graph.graphId.trim()) {
    throw new GraphStoreError('A graph needs a graph-id — it is the key replication agrees on.');
  }
  if (!graph.graphName.trim()) {
    throw new GraphStoreError(`Graph "${graph.graphId}" needs a name.`);
  }
}

export function assertEdgeIsWellFormed(edge: GraphEdge): void {
  if (edge.sourceNodeId === edge.targetNodeId) {
    throw new GraphStoreError(
      `Edge "${edge.edgeId}" connects node "${edge.sourceNodeId}" to itself.`,
    );
  }
}
