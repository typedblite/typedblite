import type { Graph, GraphEdge, GraphNode } from '@lean-agile-os/graph-store-domain';

export class CreateGraphCommand {
  public constructor(public readonly graph: Graph) {}
}

export class AddNodeCommand {
  public constructor(public readonly node: GraphNode) {}
}

export class ConnectNodesCommand {
  public constructor(public readonly edge: GraphEdge) {}
}

export class DeleteNodeCommand {
  public constructor(public readonly nodeId: string) {}
}

export class GetGraphQuery {
  public constructor(public readonly graphId: string) {}
}

export class ListNodesQuery {
  public constructor(public readonly graphId: string) {}
}

export class ListEdgesQuery {
  public constructor(public readonly graphId: string) {}
}
