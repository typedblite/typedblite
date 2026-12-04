import type { Graph, GraphEdge, GraphListCriteria, GraphNode, GraphPageCriteria } from '@typedblite/graph-store-domain';

export class CreateGraphCommand {
  public constructor(public readonly graph: Graph) {}
}

export class AddNodeCommand {
  public constructor(public readonly node: GraphNode) {}
}

export class ConnectNodesCommand {
  public constructor(public readonly edge: GraphEdge) {}
}

export class UpdateNodeCommand {
  public constructor(public readonly node: GraphNode) {}
}

export class DeleteEdgeCommand {
  public constructor(public readonly edgeId: string) {}
}

export class DeleteNodeCommand {
  public constructor(public readonly nodeId: string) {}
}

export class GetGraphQuery {
  public constructor(public readonly graphId: string) {}
}

/** Every node of a graph, or, given `page`, one page of them with the total (a `GraphNodePage`). */
export class ListNodesQuery {
  public constructor(
    public readonly graphId: string,
    public readonly page?: GraphPageCriteria,
  ) {}
}

/** Every edge of a graph, or, given `page`, one page of them with the total (a `GraphEdgePage`). */
export class ListEdgesQuery {
  public constructor(
    public readonly graphId: string,
    public readonly page?: GraphPageCriteria,
  ) {}
}

export class ListGraphsQuery {
  public constructor(public readonly criteria: GraphListCriteria) {}
}
