import { Inject } from '@nestjs/common';
import { CommandHandler, ICommandHandler, IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { Graph, GraphEdge, GraphNode, GraphRepository } from '@lean-agile-os/graph-store-domain';

import {
  AddNodeCommand,
  ConnectNodesCommand,
  CreateGraphCommand,
  DeleteNodeCommand,
  GetGraphQuery,
  ListEdgesQuery,
  ListNodesQuery,
} from './graph-store-messages';
import { GRAPH_REPOSITORY } from './graph-repository.token';

@CommandHandler(CreateGraphCommand)
export class CreateGraphHandler implements ICommandHandler<CreateGraphCommand> {
  public constructor(
    @Inject(GRAPH_REPOSITORY) private readonly repository: GraphRepository,
  ) {}

  public async execute({ graph }: CreateGraphCommand): Promise<void> {
    await this.repository.createGraph(graph);
  }
}

@CommandHandler(AddNodeCommand)
export class AddNodeHandler implements ICommandHandler<AddNodeCommand> {
  public constructor(
    @Inject(GRAPH_REPOSITORY) private readonly repository: GraphRepository,
  ) {}

  public async execute({ node }: AddNodeCommand): Promise<void> {
    await this.repository.addNode(node);
  }
}

@CommandHandler(ConnectNodesCommand)
export class ConnectNodesHandler implements ICommandHandler<ConnectNodesCommand> {
  public constructor(
    @Inject(GRAPH_REPOSITORY) private readonly repository: GraphRepository,
  ) {}

  public async execute({ edge }: ConnectNodesCommand): Promise<void> {
    await this.repository.connect(edge);
  }
}

@CommandHandler(DeleteNodeCommand)
export class DeleteNodeHandler implements ICommandHandler<DeleteNodeCommand> {
  public constructor(
    @Inject(GRAPH_REPOSITORY) private readonly repository: GraphRepository,
  ) {}

  public async execute({ nodeId }: DeleteNodeCommand): Promise<void> {
    await this.repository.deleteNode(nodeId);
  }
}

@QueryHandler(GetGraphQuery)
export class GetGraphHandler implements IQueryHandler<GetGraphQuery> {
  public constructor(
    @Inject(GRAPH_REPOSITORY) private readonly repository: GraphRepository,
  ) {}

  public async execute({ graphId }: GetGraphQuery): Promise<Graph | undefined> {
    return this.repository.findGraph(graphId);
  }
}

@QueryHandler(ListNodesQuery)
export class ListNodesHandler implements IQueryHandler<ListNodesQuery> {
  public constructor(
    @Inject(GRAPH_REPOSITORY) private readonly repository: GraphRepository,
  ) {}

  public async execute({ graphId }: ListNodesQuery): Promise<readonly GraphNode[]> {
    return this.repository.nodesOf(graphId);
  }
}

@QueryHandler(ListEdgesQuery)
export class ListEdgesHandler implements IQueryHandler<ListEdgesQuery> {
  public constructor(
    @Inject(GRAPH_REPOSITORY) private readonly repository: GraphRepository,
  ) {}

  public async execute({ graphId }: ListEdgesQuery): Promise<readonly GraphEdge[]> {
    return this.repository.edgesOf(graphId);
  }
}

export const GRAPH_STORE_HANDLERS = [
  CreateGraphHandler,
  AddNodeHandler,
  ConnectNodesHandler,
  DeleteNodeHandler,
  GetGraphHandler,
  ListNodesHandler,
  ListEdgesHandler,
];
