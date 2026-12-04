import {
  openSchemaDatabase,
  readSchemaFile,
  type TypeDBLiteDatabase,
  typeQLiteValue,
  type EmbeddedDatabase,
  type StoreOpenResult,
  type TypeDBLiteRow,
  type WriteOutcome,
  requiredRowString,
  isUniqueConstraintViolation,
} from '@typedblite/node-host';
import {
  assertEdgeIsWellFormed,
  assertGraphIsWellFormed,
  assertNodeIsWellFormed,
  DEFAULT_GRAPH_LIST_LIMIT,
  DuplicateGraphError,
  EdgeNotFoundError,
  GraphRepository,
  GraphStoreError,
  NodeNotFoundError,
  nodeFacetFromAttribute,
  nodeFacetToAttribute,
  normalisedNode,
  type Graph,
  type GraphEdge,
  type GraphEdgePage,
  type GraphListCriteria,
  type GraphNodePage,
  type GraphPageCriteria,
  type GraphListResult,
  type GraphNode,
} from '@typedblite/graph-store-domain';

/**
 * Resolve the schema from either the source tree or `dist`.
 *
 * Uses `readSchemaFile` rather than a bare `__dirname` join — ADR-015 D3 exists because a schema
 * that resolves in tests and not in the built binary is the failure this repository has already
 * shipped once. This is the third consumer of that decision.
 */
export function readGraphStoreSchema(): string {
  return readSchemaFile(import.meta.dirname, 'graph-store.schema.typeqlite');
}

export interface OpenGraphStoreOptions {
  readonly name?: string;
  readonly storagePath?: string;
  /**
   * Override the default engine (ADR-002 D1). Passed straight through — this package knows nothing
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
): Promise<StoreOpenResult> {
  return openSchemaDatabase(
    { name: options.name ?? 'graph-store', storagePath: options.storagePath, engine: options.engine },
    readGraphStoreSchema(),
  );
}

/** The bounds of a page, defaulted and checked: the same for the graph listing and for a graph's nodes and edges. */
function pageBounds(criteria: GraphPageCriteria): { readonly limit: number; readonly offset: number } {
  const limit = criteria.limit ?? DEFAULT_GRAPH_LIST_LIMIT;
  const offset = criteria.offset ?? 0;
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new GraphStoreError(`List limit must be a positive whole number; received ${limit}.`);
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new GraphStoreError(`List offset must be zero or a positive whole number; received ${offset}.`);
  }
  return { limit, offset };
}

const compareIds = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * GraphStore on TypeDBLite.
 *
 * Every interpolation goes through `typeQLiteValue`, which throws on an object rather than writing
 * `"[object Object]"` — the defect ADR-015 D13 names, and one a `String()` at a call site would
 * quietly reintroduce.
 */
export class TypeDBLiteGraphRepository extends GraphRepository {
  public constructor(private readonly database: TypeDBLiteDatabase) {
    super();
  }

  public async createGraph(graph: Graph): Promise<void> {
    assertGraphIsWellFormed(graph);
    // The sibling store's fix, applied here too: a duplicate is a *refusal*, and a caller should be
    // able to tell it from a broken store by `error.code` rather than by reading the message.
    try {
      await this.database.execute(`
        insert $g isa graph,
          has graph-id ${typeQLiteValue(graph.graphId)},
          has graph-name ${typeQLiteValue(graph.graphName)};
      `);
    } catch (error) {
      if (isUniqueConstraintViolation(error, 'graph-id')) {
        throw new DuplicateGraphError(graph.graphId);
      }
      throw error;
    }
  }

  public async addNode(node: GraphNode): Promise<WriteOutcome> {
    const clean = normalisedNode(node);
    assertNodeIsWellFormed(clean);
    return this.database.execute(`
      insert $n isa graph-node,
        has node-id ${typeQLiteValue(clean.nodeId)},
        has node-label ${typeQLiteValue(clean.label)},
        has owning-graph-id ${typeQLiteValue(clean.graphId)}${this.optionalNodeAttributes(clean)};
    `);
  }

  /** The `, has node-facet …` and `, has node-revision …` clauses of an insert, or nothing for a node that has neither. */
  private optionalNodeAttributes(node: GraphNode): string {
    const facets = (node.facets ?? []).map((facet) => `,\n        has node-facet ${typeQLiteValue(nodeFacetToAttribute(facet))}`);
    const revision = node.revision === undefined ? [] : [`,\n        has node-revision ${typeQLiteValue(node.revision)}`];
    return [...facets, ...revision].join('');
  }

  public async updateNode(node: GraphNode): Promise<void> {
    const clean = normalisedNode(node);
    assertNodeIsWellFormed(clean);
    const idClause = `has node-id ${typeQLiteValue(clean.nodeId)}`;
    const held = await this.database.query(`match $n isa graph-node, ${idClause}; select $n;`);
    if (held.rows.length === 0) throw new NodeNotFoundError(clean.nodeId);
    // 🔴 In place, in one transaction: the node's incoming edges belong to the node entity, so deleting and re-inserting it would
    // lose them. Dropping each attribute and writing the new ones is measured (Phase 03) to survive a throw and a SIGKILL.
    await this.database.transaction(async (tx) => {
      await tx.execute(`match $n isa graph-node, ${idClause}, has node-facet $f; delete has $f of $n;`);
      await tx.execute(`match $n isa graph-node, ${idClause}, has node-revision $r; delete has $r of $n;`);
      await tx.execute(`match $n isa graph-node, ${idClause}, has node-label $l; delete has $l of $n;`);
      await tx.execute(this.nodeRewrite(clean));
    });
  }

  /** The statement that writes a node's new label, facets and revision once the old ones are dropped. Protected so a test can break it after the drops. */
  protected nodeRewrite(clean: GraphNode): string {
    return `
      match $n isa graph-node, has node-id ${typeQLiteValue(clean.nodeId)};
      insert $n has node-label ${typeQLiteValue(clean.label)}${this.optionalNodeAttributes(clean)};
    `;
  }

  public async connect(edge: GraphEdge): Promise<void> {
    assertEdgeIsWellFormed(edge);
    const label = edge.label === undefined ? '' : `,\n        has edge-label ${typeQLiteValue(edge.label)}`;
    await this.database.execute(`
      match
        $s isa graph-node, has node-id ${typeQLiteValue(edge.sourceNodeId)};
        $t isa graph-node, has node-id ${typeQLiteValue(edge.targetNodeId)};
      insert $e isa graph-edge, links (source: $s, target: $t),
        has edge-id ${typeQLiteValue(edge.edgeId)}${label};
    `);
  }

  public async findGraph(graphId: string): Promise<Graph | undefined> {
    const result = await this.database.query(`
      match $g isa graph, has graph-id ${typeQLiteValue(graphId)}, has graph-name $name;
      select $name;
    `);
    const row = result.rows[0];
    return row
      ? { graphId, graphName: requiredRowString(row, 'name') }
      : undefined;
  }

  public async nodesOf(graphId: string): Promise<readonly GraphNode[]> {
    const g = typeQLiteValue(graphId);
    const base = await this.database.query(`
      match $n isa graph-node,
        has owning-graph-id ${g},
        has node-id $id,
        has node-label $label;
      select $id, $label;
    `);
    // 🔴 Facets and revision are *optional* and facets are *repeated*, so folding them into the base match would drop every node
    // that has none. One query each, for the whole graph, grouped here.
    const facets = new Map<string, string[]>();
    const facetRows = await this.database.query(`
      match $n isa graph-node, has owning-graph-id ${g}, has node-id $id, has node-facet $f;
      select $id, $f;
    `);
    for (const row of facetRows.rows) {
      const id = requiredRowString(row, 'id');
      facets.set(id, [...(facets.get(id) ?? []), requiredRowString(row, 'f')]);
    }
    const revisions = new Map<string, string>();
    const revisionRows = await this.database.query(`
      match $n isa graph-node, has owning-graph-id ${g}, has node-id $id, has node-revision $r;
      select $id, $r;
    `);
    for (const row of revisionRows.rows) revisions.set(requiredRowString(row, 'id'), requiredRowString(row, 'r'));

    return base.rows.map((row: TypeDBLiteRow) => {
      const nodeId = requiredRowString(row, 'id');
      const held = (facets.get(nodeId) ?? []).sort();
      const revision = revisions.get(nodeId);
      return {
        nodeId,
        graphId,
        label: requiredRowString(row, 'label'),
        ...(held.length > 0 ? { facets: held.map(nodeFacetFromAttribute) } : {}),
        ...(revision === undefined ? {} : { revision }),
      };
    });
  }

  public async edgesOf(graphId: string): Promise<readonly GraphEdge[]> {
    const g = typeQLiteValue(graphId);
    const result = await this.database.query(`
      match
        $s isa graph-node, has owning-graph-id ${g}, has node-id $source;
        $t isa graph-node, has node-id $target;
        $e isa graph-edge, links (source: $s, target: $t), has edge-id $id;
      select $id, $source, $target;
    `);
    const labelRows = await this.database.query(`
      match
        $s isa graph-node, has owning-graph-id ${g};
        $t isa graph-node;
        $e isa graph-edge, links (source: $s, target: $t), has edge-id $id, has edge-label $label;
      select $id, $label;
    `);
    const labels = new Map(labelRows.rows.map((row: TypeDBLiteRow) => [requiredRowString(row, 'id'), requiredRowString(row, 'label')]));
    return result.rows.map((row: TypeDBLiteRow) => {
      const edgeId = requiredRowString(row, 'id');
      const label = labels.get(edgeId);
      return {
        edgeId,
        sourceNodeId: requiredRowString(row, 'source'),
        targetNodeId: requiredRowString(row, 'target'),
        ...(label === undefined ? {} : { label }),
      };
    });
  }

  /**
   * A page of a graph's nodes, in node-id order. **The store still reads the whole graph to answer it**: what a page saves is what
   * crosses to the caller (measured, Phase 01), not what the engine reads.
   */
  public async nodePage(graphId: string, criteria: GraphPageCriteria): Promise<GraphNodePage> {
    const { limit, offset } = pageBounds(criteria);
    const all = [...(await this.nodesOf(graphId))].sort((a, b) => compareIds(a.nodeId, b.nodeId));
    return { nodes: all.slice(offset, offset + limit), total: all.length, limit, offset };
  }

  /** A page of a graph's edges, in edge-id order. As with {@link nodePage}, the whole graph is read to answer it. */
  public async edgePage(graphId: string, criteria: GraphPageCriteria): Promise<GraphEdgePage> {
    const { limit, offset } = pageBounds(criteria);
    const all = [...(await this.edgesOf(graphId))].sort((a, b) => compareIds(a.edgeId, b.edgeId));
    return { edges: all.slice(offset, offset + limit), total: all.length, limit, offset };
  }

  public async listGraphs(criteria: GraphListCriteria): Promise<GraphListResult> {
    const { limit, offset } = pageBounds(criteria);
    const result = await this.database.query(`
      match $g isa graph, has graph-id $id, has graph-name $name;
      select $id, $name;
    `);
    const all = result.rows
      .map((row: TypeDBLiteRow) => ({ graphId: requiredRowString(row, 'id'), graphName: requiredRowString(row, 'name') }))
      .sort((a, b) => compareIds(a.graphId, b.graphId));
    return { graphs: all.slice(offset, offset + limit), total: all.length, limit, offset };
  }

  public async deleteNode(nodeId: string): Promise<void> {
    const id = typeQLiteValue(nodeId);
    // 🔴 The edges first, by each role, then the node, **in one transaction** (measured, Phase 03): a plain delete of the node row
    // leaves its edge rows stored and wired to nothing, and an interruption between the two steps must not leave a node whose
    // edges are half gone.
    await this.database.transaction(async (tx) => {
      await tx.execute(`match $n isa graph-node, has node-id ${id}; $e isa graph-edge, links (source: $n); delete $e;`);
      await tx.execute(`match $n isa graph-node, has node-id ${id}; $e isa graph-edge, links (target: $n); delete $e;`);
      await tx.execute(`match $n isa graph-node, has node-id ${id}; delete $n;`);
    });
  }

  public async deleteEdge(edgeId: string): Promise<void> {
    const id = typeQLiteValue(edgeId);
    const held = await this.database.query(`match $e isa graph-edge, has edge-id ${id}; select $e;`);
    if (held.rows.length === 0) throw new EdgeNotFoundError(edgeId);
    await this.database.execute(`match $e isa graph-edge, has edge-id ${id}; delete $e;`);
  }
}
