import { Inject } from '@nestjs/common';
import { CommandHandler, EventBus, ICommandHandler, IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { GraphNodeAddedEvent } from '@typedblite/graph-store-domain';
import type { Graph, GraphEdge, GraphEdgePage, GraphListResult, GraphNode, GraphNodePage, GraphRepository } from '@typedblite/graph-store-domain';

import {
  AddNodeCommand,
  ConnectNodesCommand,
  CreateGraphCommand,
  DeleteEdgeCommand,
  DeleteNodeCommand,
  GetGraphQuery,
  ListEdgesQuery,
  ListGraphsQuery,
  ListNodesQuery,
  UpdateNodeCommand,
} from './graph-store-messages.js';
import { GRAPH_REPOSITORY } from './graph-repository.token.js';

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
    // 🔴 `@Inject(EventBus)` explicitly, NOT a bare typed parameter.
    //
    // Nest resolves an untokenised constructor parameter from `design:paramtypes`, which only
    // exists when the compiler emits decorator metadata. ts-jest does; **tsx/esbuild does not**.
    // So `private readonly eventBus: EventBus` injected fine in this context's own spec and
    // arrived as `undefined` in the multi-process replication fixture, which runs under tsx —
    // `TypeError: Cannot read properties of undefined (reading 'publish')`, in the one place that
    // proves the capability by running it. An explicit token needs no metadata and works in both.
    @Inject(EventBus) private readonly eventBus: EventBus,
  ) {}

  /**
   * 🔴 **This is the layer ADR-004 puts the decision in.** The engine returns diagnostics; it does
   * not publish anything, and must not — `change-stream.ts` records that the runtime avoided even
   * the *name* `EventSource` to stay clear of the events domain. Deciding that these belong in a
   * payload is an application concern, and it is made here.
   *
   * The diagnostics carry ranges and messages, never echoed source: this payload replicates, and an
   * `insert` diagnostic quoting its statement would carry attribute values across the change stream
   * and into whatever logs it (ADR-004 D4).
   */
  public async execute({ node }: AddNodeCommand): Promise<void> {
    const { diagnostics } = await this.repository.addNode(node);
    this.eventBus.publish(
      new GraphNodeAddedEvent(node.nodeId, node.graphId, diagnostics),
    );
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

@CommandHandler(UpdateNodeCommand)
export class UpdateNodeHandler implements ICommandHandler<UpdateNodeCommand> {
  public constructor(
    @Inject(GRAPH_REPOSITORY) private readonly repository: GraphRepository,
  ) {}

  public async execute({ node }: UpdateNodeCommand): Promise<void> {
    await this.repository.updateNode(node);
  }
}

@CommandHandler(DeleteEdgeCommand)
export class DeleteEdgeHandler implements ICommandHandler<DeleteEdgeCommand> {
  public constructor(
    @Inject(GRAPH_REPOSITORY) private readonly repository: GraphRepository,
  ) {}

  public async execute({ edgeId }: DeleteEdgeCommand): Promise<void> {
    await this.repository.deleteEdge(edgeId);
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

@QueryHandler(ListGraphsQuery)
export class ListGraphsHandler implements IQueryHandler<ListGraphsQuery> {
  public constructor(
    @Inject(GRAPH_REPOSITORY) private readonly repository: GraphRepository,
  ) {}

  public async execute({ criteria }: ListGraphsQuery): Promise<GraphListResult> {
    return this.repository.listGraphs(criteria);
  }
}

@QueryHandler(ListNodesQuery)
export class ListNodesHandler implements IQueryHandler<ListNodesQuery> {
  public constructor(
    @Inject(GRAPH_REPOSITORY) private readonly repository: GraphRepository,
  ) {}

  public async execute({ graphId, page }: ListNodesQuery): Promise<readonly GraphNode[] | GraphNodePage> {
    return page === undefined ? this.repository.nodesOf(graphId) : this.repository.nodePage(graphId, page);
  }
}

@QueryHandler(ListEdgesQuery)
export class ListEdgesHandler implements IQueryHandler<ListEdgesQuery> {
  public constructor(
    @Inject(GRAPH_REPOSITORY) private readonly repository: GraphRepository,
  ) {}

  public async execute({ graphId, page }: ListEdgesQuery): Promise<readonly GraphEdge[] | GraphEdgePage> {
    return page === undefined ? this.repository.edgesOf(graphId) : this.repository.edgePage(graphId, page);
  }
}

export const GRAPH_STORE_HANDLERS = [
  CreateGraphHandler,
  AddNodeHandler,
  ConnectNodesHandler,
  UpdateNodeHandler,
  DeleteEdgeHandler,
  DeleteNodeHandler,
  GetGraphHandler,
  ListGraphsHandler,
  ListNodesHandler,
  ListEdgesHandler,
];
