import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { CommandBus, EventBus, QueryBus } from '@nestjs/cqrs';
import type { INestApplicationContext } from '@nestjs/common';
import { GraphNodeAddedEvent } from '@typedblite/graph-store-domain';
import type {
  Graph,
  GraphEdge,
  GraphListCriteria,
  GraphEdgePage,
  GraphListResult,
  GraphNode,
  GraphNodePage,
  GraphPageCriteria,
  GraphRepository,
  WriteOutcome,
} from '@typedblite/graph-store-domain';
import type { ExecutionDiagnostic } from '@typedblite/persistence-domain';

import { GraphStoreApplicationModule } from './graph-store-application.module.js';
import { GRAPH_REPOSITORY } from './graph-repository.token.js';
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
  /** Whatever the engine would have reported. Set by a test that cares; empty otherwise. */
  public diagnostics: readonly ExecutionDiagnostic[] = [];

  async addNode(node: GraphNode): Promise<WriteOutcome> {
    this.nodes.push(node);
    return { diagnostics: this.diagnostics };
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
  public pages: { readonly of: 'nodes' | 'edges'; readonly graphId: string; readonly criteria: GraphPageCriteria }[] = [];
  async nodePage(graphId: string, criteria: GraphPageCriteria): Promise<GraphNodePage> {
    this.pages.push({ of: 'nodes', graphId, criteria });
    return { nodes: this.nodes.filter((node) => node.graphId === graphId), total: 1, limit: criteria.limit ?? 100, offset: criteria.offset ?? 0 };
  }
  async edgePage(graphId: string, criteria: GraphPageCriteria): Promise<GraphEdgePage> {
    this.pages.push({ of: 'edges', graphId, criteria });
    return { edges: this.edges, total: this.edges.length, limit: criteria.limit ?? 100, offset: criteria.offset ?? 0 };
  }
  async deleteNode(nodeId: string): Promise<void> {
    this.deleted.push(nodeId);
  }
  public readonly updated: GraphNode[] = [];
  public readonly edgesDeleted: string[] = [];
  public listed: GraphListCriteria[] = [];
  async updateNode(node: GraphNode): Promise<void> {
    this.updated.push(node);
  }
  async deleteEdge(edgeId: string): Promise<void> {
    this.edgesDeleted.push(edgeId);
  }
  async listGraphs(criteria: GraphListCriteria): Promise<GraphListResult> {
    this.listed.push(criteria);
    return { graphs: this.graphs, total: this.graphs.length, limit: criteria.limit ?? 100, offset: criteria.offset ?? 0 };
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

  it('resolves it for the three additions: update a node, delete an edge, list the graphs', async () => {
    const node = { nodeId: 'n-1', graphId: 'g-1', label: 'Domain', revision: '2-a' };
    await commands.execute(new UpdateNodeCommand(node));
    await commands.execute(new DeleteEdgeCommand('e-1'));
    await commands.execute(new CreateGraphCommand({ graphId: 'g-1', graphName: 'Architecture' }));
    const page = await queries.execute(new ListGraphsQuery({ limit: 5 }));

    expect(repository.updated).toEqual([node]);
    expect(repository.edgesDeleted).toEqual(['e-1']);
    expect(repository.listed).toEqual([{ limit: 5 }]);
    expect(page).toEqual({ graphs: [{ graphId: 'g-1', graphName: 'Architecture' }], total: 1, limit: 5, offset: 0 });
  });

  it('publishes no node-added event for an update: the engine reports nothing an update could carry', async () => {
    const events = context.get(EventBus);
    const seen: unknown[] = [];
    const subscription = events.subscribe((event) => seen.push(event));
    await commands.execute(new UpdateNodeCommand({ nodeId: 'n-1', graphId: 'g-1', label: 'Domain' }));
    subscription.unsubscribe();
    expect(seen).toEqual([]);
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
    expect(repository.pages).toEqual([]);
  });

  it('answers a page only when one is asked for, and the whole array otherwise', async () => {
    await commands.execute(new AddNodeCommand({ nodeId: 'n-1', graphId: 'g-1', label: 'Domain' }));

    await expect(queries.execute(new ListNodesQuery('g-1', { limit: 5, offset: 2 }))).resolves.toEqual({
      nodes: [{ nodeId: 'n-1', graphId: 'g-1', label: 'Domain' }],
      total: 1,
      limit: 5,
      offset: 2,
    });
    await expect(queries.execute(new ListEdgesQuery('g-1', { limit: 7 }))).resolves.toEqual({ edges: [], total: 0, limit: 7, offset: 0 });
    expect(repository.pages).toEqual([
      { of: 'nodes', graphId: 'g-1', criteria: { limit: 5, offset: 2 } },
      { of: 'edges', graphId: 'g-1', criteria: { limit: 7 } },
    ]);
  });
  /**
   * 🔴 ADR-004, proved end to end rather than by inspecting a report in place.
   *
   * The engine returns diagnostics and publishes nothing — it has no dependency on the events
   * domain and must not acquire one. Deciding they belong in a payload is the application layer's
   * job, and this asserts that decision arrives **through the event bus**, which is the only way to
   * know a subscriber would actually see it.
   */
  it('carries the engine diagnostics into a published DomainEvent payload', async () => {
    const events = context.get(EventBus);
    const seen: GraphNodeAddedEvent[] = [];
    const subscription = events.subscribe((event) => {
      if (event instanceof GraphNodeAddedEvent) seen.push(event);
    });

    repository.diagnostics = [
      {
        range: { start: { line: 0, character: 7 }, end: { line: 0, character: 11 } },
        severity: 3,
        code: 'typedblite.wrote',
        message: 'Wrote 1 thing(s), 3 attribute(s), 0 role player(s).',
        source: 'typedblite',
      },
    ];

    await commands.execute(
      new AddNodeCommand({ nodeId: 'n-9', graphId: 'g-1', label: 'Domain' }),
    );
    subscription.unsubscribe();

    expect(seen).toHaveLength(1);
    expect(seen[0].nodeId).toBe('n-9');
    expect(seen[0].diagnostics).toEqual(repository.diagnostics);
    // The payload carries a range and a message, and no echoed source text (ADR-004 D4).
    expect(seen[0].diagnostics[0].range.start.line).toBe(0);
    expect(seen[0].diagnostics[0].message).not.toContain('insert');
  });

  it('publishes an empty diagnostics list rather than omitting the field', async () => {
    const events = context.get(EventBus);
    const seen: GraphNodeAddedEvent[] = [];
    const subscription = events.subscribe((event) => {
      if (event instanceof GraphNodeAddedEvent) seen.push(event);
    });

    await commands.execute(
      new AddNodeCommand({ nodeId: 'n-10', graphId: 'g-1', label: 'Domain' }),
    );
    subscription.unsubscribe();

    // A consumer can always read `.diagnostics`; absent and empty are not two cases to handle.
    expect(seen[0].diagnostics).toEqual([]);
  });
});
