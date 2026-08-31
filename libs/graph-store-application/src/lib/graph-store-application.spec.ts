import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { INestApplicationContext } from '@nestjs/common';
import type {
  Graph,
  GraphEdge,
  GraphNode,
  GraphRepository,
} from '@lean-agile-os/graph-store-domain';

import { GraphStoreApplicationModule } from './graph-store-application.module';
import { GRAPH_REPOSITORY } from './graph-repository.token';
import {
  AddNodeCommand,
  ConnectNodesCommand,
  CreateGraphCommand,
  DeleteNodeCommand,
  GetGraphQuery,
  ListEdgesQuery,
  ListNodesQuery,
} from './graph-store-messages';

/**
 * 🔴 This suite exists for the wiring, not the handlers.
 *
 * The handlers are one line each; what has repeatedly gone wrong in this repository is Nest
 * resolving a provider within its *declaring* module's scope, so a token supplied by the importing
 * module is invisible and every dispatch fails at runtime while the types look fine. `withRepository`
 * is the answer, and this proves it resolves — including for queries, which are registered on a
 * different bus and so can be wired correctly for commands and still be wrong.
 */
class FakeGraphRepository implements GraphRepository {
  public readonly graphs: Graph[] = [];
  public readonly nodes: GraphNode[] = [];
  public readonly edges: GraphEdge[] = [];
  public readonly deleted: string[] = [];

  async createGraph(graph: Graph): Promise<void> {
    this.graphs.push(graph);
  }
  async addNode(node: GraphNode): Promise<void> {
    this.nodes.push(node);
  }
  async connect(edge: GraphEdge): Promise<void> {
    this.edges.push(edge);
  }
  async findGraph(graphId: string): Promise<Graph | undefined> {
    return this.graphs.find((graph) => graph.graphId === graphId);
  }
  async nodesOf(graphId: string): Promise<readonly GraphNode[]> {
    return this.nodes.filter((node) => node.graphId === graphId);
  }
  async edgesOf(): Promise<readonly GraphEdge[]> {
    return this.edges;
  }
  async deleteNode(nodeId: string): Promise<void> {
    this.deleted.push(nodeId);
  }
}

describe('GraphStoreApplicationModule.withRepository', () => {
  let context: INestApplicationContext;
  let commands: CommandBus;
  let queries: QueryBus;
  let repository: FakeGraphRepository;

  beforeEach(async () => {
    repository = new FakeGraphRepository();
    const moduleRef = await Test.createTestingModule({
      imports: [
        GraphStoreApplicationModule.withRepository({
          provide: GRAPH_REPOSITORY,
          useValue: repository,
        }),
      ],
    }).compile();
    context = moduleRef.createNestApplication();
    await context.init();
    commands = context.get(CommandBus);
    queries = context.get(QueryBus);
  });

  afterEach(async () => {
    await context?.close();
  });

  it('resolves the repository for a command handler', async () => {
    await commands.execute(
      new CreateGraphCommand({ graphId: 'g-1', graphName: 'Architecture' }),
    );
    expect(repository.graphs).toEqual([
      { graphId: 'g-1', graphName: 'Architecture' },
    ]);
  });

  it('resolves it for every command, not just the first registered', async () => {
    await commands.execute(
      new AddNodeCommand({ nodeId: 'n-1', graphId: 'g-1', label: 'Domain' }),
    );
    await commands.execute(
      new ConnectNodesCommand({
        edgeId: 'e-1',
        sourceNodeId: 'n-1',
        targetNodeId: 'n-2',
      }),
    );
    await commands.execute(new DeleteNodeCommand('n-1'));

    expect(repository.nodes).toHaveLength(1);
    expect(repository.edges).toHaveLength(1);
    expect(repository.deleted).toEqual(['n-1']);
  });

  it('resolves it on the query bus too, which is registered separately', async () => {
    await commands.execute(
      new CreateGraphCommand({ graphId: 'g-1', graphName: 'Architecture' }),
    );
    await commands.execute(
      new AddNodeCommand({ nodeId: 'n-1', graphId: 'g-1', label: 'Domain' }),
    );

    await expect(queries.execute(new GetGraphQuery('g-1'))).resolves.toEqual({
      graphId: 'g-1',
      graphName: 'Architecture',
    });
    await expect(queries.execute(new ListNodesQuery('g-1'))).resolves.toHaveLength(1);
    await expect(queries.execute(new ListEdgesQuery('g-1'))).resolves.toEqual([]);
  });
});
