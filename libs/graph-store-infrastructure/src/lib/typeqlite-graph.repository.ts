import {
  readSchemaFile,
  TypeDbDatabase,
  typeQlValue,
  type EmbeddedDatabase,
  type TypeDbRow,
  type WriteOutcome,
  requiredRowString,
  isUniqueConstraintViolation,
} from '@lean-agile-os/persistence-infrastructure';
import {
  assertEdgeIsWellFormed,
  assertGraphIsWellFormed,
  DuplicateGraphError,
  GraphRepository,
  type Graph,
  type GraphEdge,
  type GraphNode,
} from '@lean-agile-os/graph-store-domain';

/**
 * Resolve the schema from either the source tree or `dist`.
 *
 * Uses `readSchemaFile` rather than a bare `__dirname` join — ADR-015 D3 exists because a schema
 * that resolves in tests and not in the built binary is the failure this repository has already
 * shipped once. This is the third consumer of that decision.
 */
export function readGraphStoreSchema(): string {
  return readSchemaFile(__dirname, 'graph-store.schema.typeql');
}

export interface OpenGraphStoreOptions {
  readonly name?: string;
  readonly storagePath?: string;
  /**
   * Override the default engine (ADR-018 D1). Passed straight through — this package knows nothing
   * about which engines exist.
   *
   * 🔴 A caller that needs the **change log** supplies its own engine and keeps a reference to it.
   * The five-method port deliberately does not expose replication concerns, so the composition root
   * is what holds both, rather than the port growing to suit one consumer.
   */
  readonly engine?: EmbeddedDatabase;
}

/** Open a GraphStore database with the schema applied, so no caller can forget the `define`. */
export async function openGraphStore(
  options: OpenGraphStoreOptions = {},
): Promise<TypeDbDatabase> {
  const database = await TypeDbDatabase.open({
    name: options.name ?? 'graph-store',
    ...(options.storagePath ? { storagePath: options.storagePath } : {}),
    ...(options.engine ? { engine: options.engine } : {}),
  });
  await database.define(readGraphStoreSchema());
  return database;
}

/**
 * GraphStore on TypeQLite.
 *
 * Every interpolation goes through `typeQlValue`, which throws on an object rather than writing
 * `"[object Object]"` — the defect ADR-015 D13 names, and one a `String()` at a call site would
 * quietly reintroduce.
 */
export class TypeQliteGraphRepository extends GraphRepository {
  public constructor(private readonly database: TypeDbDatabase) {
    super();
  }

  public async createGraph(graph: Graph): Promise<void> {
    assertGraphIsWellFormed(graph);
    // The sibling store's fix, applied here too: a duplicate is a *refusal*, and a caller should be
    // able to tell it from a broken store by `error.code` rather than by reading the message.
    try {
      await this.database.execute(`
        insert $g isa graph,
          has graph-id ${typeQlValue(graph.graphId)},
          has graph-name ${typeQlValue(graph.graphName)};
      `);
    } catch (error) {
      if (isUniqueConstraintViolation(error, 'graph-id')) {
        throw new DuplicateGraphError(graph.graphId);
      }
      throw error;
    }
  }

  public async addNode(node: GraphNode): Promise<WriteOutcome> {
    return this.database.execute(`
      insert $n isa graph-node,
        has node-id ${typeQlValue(node.nodeId)},
        has node-label ${typeQlValue(node.label)},
        has owning-graph-id ${typeQlValue(node.graphId)};
    `);
  }

  public async connect(edge: GraphEdge): Promise<void> {
    assertEdgeIsWellFormed(edge);
    await this.database.execute(`
      match
        $s isa graph-node, has node-id ${typeQlValue(edge.sourceNodeId)};
        $t isa graph-node, has node-id ${typeQlValue(edge.targetNodeId)};
      insert $e isa graph-edge, links (source: $s, target: $t),
        has edge-id ${typeQlValue(edge.edgeId)};
    `);
  }

  public async findGraph(graphId: string): Promise<Graph | undefined> {
    const result = await this.database.query(`
      match $g isa graph, has graph-id ${typeQlValue(graphId)}, has graph-name $name;
      select $name;
    `);
    const row = result.rows[0];
    return row
      ? { graphId, graphName: requiredRowString(row, 'name') }
      : undefined;
  }

  public async nodesOf(graphId: string): Promise<readonly GraphNode[]> {
    const result = await this.database.query(`
      match $n isa graph-node,
        has owning-graph-id ${typeQlValue(graphId)},
        has node-id $id,
        has node-label $label;
      select $id, $label;
    `);
    return result.rows.map((row: TypeDbRow) => ({
      nodeId: requiredRowString(row, 'id'),
      graphId,
      label: requiredRowString(row, 'label'),
    }));
  }

  public async edgesOf(graphId: string): Promise<readonly GraphEdge[]> {
    const result = await this.database.query(`
      match
        $s isa graph-node, has owning-graph-id ${typeQlValue(graphId)}, has node-id $source;
        $t isa graph-node, has node-id $target;
        $e isa graph-edge, links (source: $s, target: $t), has edge-id $id;
      select $id, $source, $target;
    `);
    return result.rows.map((row: TypeDbRow) => ({
      edgeId: requiredRowString(row, 'id'),
      sourceNodeId: requiredRowString(row, 'source'),
      targetNodeId: requiredRowString(row, 'target'),
    }));
  }

  public async deleteNode(nodeId: string): Promise<void> {
    await this.database.execute(`
      match $n isa graph-node, has node-id ${typeQlValue(nodeId)};
      delete $n;
    `);
  }
}
