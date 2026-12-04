import type { PromiseAction } from '@cucumber/screenplay';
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
} from '@typedblite/graph-store-application';
import type { Graph, GraphEdge, GraphEdgePage, GraphListCriteria, GraphListResult, GraphNode, GraphNodePage, GraphPageCriteria } from '@typedblite/graph-store-domain';

import type { StoresWorld } from './world.js';

export const createGraph =
  (graph: Graph): PromiseAction<void, StoresWorld> =>
  async (actor) =>
    actor.world.commands.execute(new CreateGraphCommand(graph));

export const addNode =
  (node: GraphNode): PromiseAction<void, StoresWorld> =>
  async (actor) =>
    actor.world.commands.execute(new AddNodeCommand(node));

export const connectNodes =
  (edge: GraphEdge): PromiseAction<void, StoresWorld> =>
  async (actor) =>
    actor.world.commands.execute(new ConnectNodesCommand(edge));

export const deleteNode =
  (nodeId: string): PromiseAction<void, StoresWorld> =>
  async (actor) =>
    actor.world.commands.execute(new DeleteNodeCommand(nodeId));

export const updateNode =
  (node: GraphNode): PromiseAction<void, StoresWorld> =>
  async (actor) =>
    actor.world.commands.execute(new UpdateNodeCommand(node));

export const deleteEdge =
  (edgeId: string): PromiseAction<void, StoresWorld> =>
  async (actor) =>
    actor.world.commands.execute(new DeleteEdgeCommand(edgeId));

export const graphListFor =
  (criteria: GraphListCriteria = {}): PromiseAction<GraphListResult, StoresWorld> =>
  async (actor) =>
    actor.world.queries.execute(new ListGraphsQuery(criteria));

export const graphWithId =
  (graphId: string): PromiseAction<Graph | undefined, StoresWorld> =>
  async (actor) =>
    actor.world.queries.execute(new GetGraphQuery(graphId));

export const nodesOf =
  (graphId: string): PromiseAction<readonly GraphNode[], StoresWorld> =>
  async (actor) =>
    actor.world.queries.execute(new ListNodesQuery(graphId));

export const edgesOf =
  (graphId: string): PromiseAction<readonly GraphEdge[], StoresWorld> =>
  async (actor) =>
    actor.world.queries.execute(new ListEdgesQuery(graphId));

export const nodePageOf =
  (graphId: string, page: GraphPageCriteria): PromiseAction<GraphNodePage, StoresWorld> =>
  async (actor) =>
    (await actor.world.queries.execute(new ListNodesQuery(graphId, page))) as GraphNodePage;

export const edgePageOf =
  (graphId: string, page: GraphPageCriteria): PromiseAction<GraphEdgePage, StoresWorld> =>
  async (actor) =>
    (await actor.world.queries.execute(new ListEdgesQuery(graphId, page))) as GraphEdgePage;
