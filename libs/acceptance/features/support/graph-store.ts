import type { PromiseAction } from '@cucumber/screenplay';
import {
  AddNodeCommand,
  ConnectNodesCommand,
  CreateGraphCommand,
  DeleteNodeCommand,
  GetGraphQuery,
  ListEdgesQuery,
  ListNodesQuery,
} from '@typedblite/graph-store-application';
import type { Graph, GraphEdge, GraphNode } from '@typedblite/graph-store-domain';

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
