import {
  TOOL_EXIT_CODES,
  ToolRuntimeError,
  type OperationInputSchema,
  type ToolOperationDescriptor,
} from '@devx-micro/app-runtime';
import type { Graph, GraphEdge, GraphNode } from '@typedblite/graph-store-domain';

import {
  AddNodeCommand,
  ConnectNodesCommand,
  CreateGraphCommand,
  DeleteNodeCommand,
  GetGraphQuery,
  ListEdgesQuery,
  ListNodesQuery,
} from './graph-store-messages.js';

/**
 * 🔴 **This context uses the descriptor's `validate` hook.**
 *
 * Coercing inside `createRequest` with `str(input, key, fallback)` helpers means a missing key becomes an empty string and fails somewhere
 * downstream with no mention of the key that was absent. That is tolerable where a command takes
 * primitives; it is not tolerable here, because three of these commands take **domain objects**.
 *
 * `Graph`, `GraphNode` and `GraphEdge` are plain interfaces of required strings, so an
 * `input['graph'] as Graph` cast would let `{}` type-check its way into the repository and surface
 * as a TypeQLite insert of `undefined`.
 *
 * `CqrsToolRuntime.dispatch` calls `validate` before `createRequest` and turns a `ToolRuntimeError`
 * into an error envelope carrying its code, message and exit code. Anything else thrown becomes a
 * generic `HANDLER_FAILURE` with whatever `error.message` happened to say — which is the "stack
 * trace, not a usable message" outcome the feature's Definition of Done rules out.
 */
function invalid(message: string): never {
  throw new ToolRuntimeError('INVALID_INPUT', message, TOOL_EXIT_CODES.usage);
}

/**
 * A required string, named by the key the **caller** typed rather than the domain field it becomes.
 * A caller who cannot see this source has to be able to act on the message.
 */
function required(
  input: Record<string, unknown>,
  key: string,
  operation: string,
): string {
  const value = input[key];
  if (typeof value !== 'string' || value.trim() === '') {
    return invalid(
      `${operation} needs a non-empty string '${key}'; received ${describe(value)}.`,
    );
  }
  return value;
}

/** The object-valued input the three domain-object commands take, before its fields are read. */
function object(
  input: Record<string, unknown>,
  key: string,
  operation: string,
): Record<string, unknown> {
  const value = input[key];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return invalid(
      `${operation} needs an object '${key}'; received ${describe(value)}.`,
    );
  }
  return value as Record<string, unknown>;
}

function field(
  source: Record<string, unknown>,
  key: string,
  path: string,
  operation: string,
): string {
  const value = source[key];
  if (typeof value !== 'string' || value.trim() === '') {
    return invalid(
      `${operation} needs a non-empty string '${path}'; received ${describe(value)}.`,
    );
  }
  return value;
}

/** Says what arrived without echoing it — an input can carry values worth keeping out of logs. */
function describe(value: unknown): string {
  if (value === undefined) return 'nothing';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return `a ${typeof value}`;
}

/**
 * 🔴 `inputSchema` restates what `validate` reads, so an agent can be offered the operation as an MCP tool
 * (nothing without one can be). The runtime never reads it: it is documentation, and
 * `graph-store-tool-operations.spec.ts` proves each one agrees with its `validate`, both ways.
 */
const text: OperationInputSchema = { type: 'string' };
const graphIdInput: OperationInputSchema = {
  type: 'object',
  properties: { 'graph-id': text },
  required: ['graph-id'],
};

/**
 * The `graph-store` tool surface, shared by every transport so `--help` text and REPL completion
 * come from one list.
 *
 * 🔴 **Named `graph.*`, for the aggregate rather than the context.** `data-store` proxies these as
 * `data-store graph.create`; a `graph-store.*` prefix would read `data-store graph-store.create`,
 * and a rename later breaks two surfaces at once.
 *
 * 🔴 **`kind` is not documentation — it selects the bus.** `CqrsToolRuntime.dispatch` reads
 * `kind === 'command' ? commandBus : queryBus`, so a descriptor that disagrees with its handler's
 * decorator is listed correctly by `--help` and fails at dispatch. A command declared on the
 * query bus is found only by calling it. Each `kind` below was checked against the
 * decorator in `graph-store-handlers.ts`, and `graph-store-tool-operations.spec.ts` dispatches
 * every one of them rather than inspecting the list.
 */
export function createGraphStoreToolOperations(): readonly ToolOperationDescriptor[] {
  return [
    {
      name: 'graph.create',
      summary: 'Create a named graph. The graph-id is the key replication agrees on',
      kind: 'command',
      inputSchema: {
        type: 'object',
        properties: {
          graph: {
            type: 'object',
            properties: { graphId: text, graphName: text },
            required: ['graphId', 'graphName'],
          },
        },
        required: ['graph'],
      },
      validate: (input) => {
        const graph = object(input, 'graph', 'graph.create');
        return {
          graph: {
            graphId: field(graph, 'graphId', 'graph.graphId', 'graph.create'),
            graphName: field(graph, 'graphName', 'graph.graphName', 'graph.create'),
          } satisfies Graph,
        };
      },
      createRequest: (input) => new CreateGraphCommand(input['graph'] as Graph),
    },
    {
      name: 'graph.get',
      summary: 'One graph by id, or nothing',
      kind: 'query',
      inputSchema: graphIdInput,
      validate: (input) => ({
        'graph-id': required(input, 'graph-id', 'graph.get'),
      }),
      createRequest: (input) => new GetGraphQuery(input['graph-id'] as string),
    },
    {
      name: 'graph.node.add',
      summary:
        'Add a node to a graph, publishing what the engine reported while writing it',
      kind: 'command',
      inputSchema: {
        type: 'object',
        properties: {
          node: {
            type: 'object',
            properties: { nodeId: text, graphId: text, label: text },
            required: ['nodeId', 'graphId', 'label'],
          },
        },
        required: ['node'],
      },
      validate: (input) => {
        const node = object(input, 'node', 'graph.node.add');
        return {
          node: {
            nodeId: field(node, 'nodeId', 'node.nodeId', 'graph.node.add'),
            graphId: field(node, 'graphId', 'node.graphId', 'graph.node.add'),
            label: field(node, 'label', 'node.label', 'graph.node.add'),
          } satisfies GraphNode,
        };
      },
      createRequest: (input) => new AddNodeCommand(input['node'] as GraphNode),
    },
    {
      name: 'graph.node.delete',
      summary: 'Remove a node by id',
      kind: 'command',
      inputSchema: {
        type: 'object',
        properties: { 'node-id': text },
        required: ['node-id'],
      },
      validate: (input) => ({
        'node-id': required(input, 'node-id', 'graph.node.delete'),
      }),
      createRequest: (input) => new DeleteNodeCommand(input['node-id'] as string),
    },
    {
      name: 'graph.node.list',
      summary: 'Every node in a graph',
      kind: 'query',
      inputSchema: graphIdInput,
      validate: (input) => ({
        'graph-id': required(input, 'graph-id', 'graph.node.list'),
      }),
      createRequest: (input) => new ListNodesQuery(input['graph-id'] as string),
    },
    {
      name: 'graph.edge.connect',
      summary:
        'Connect two nodes with a directed edge — a relation, so role players are exercised',
      kind: 'command',
      inputSchema: {
        type: 'object',
        properties: {
          edge: {
            type: 'object',
            properties: {
              edgeId: text,
              sourceNodeId: text,
              targetNodeId: text,
            },
            required: ['edgeId', 'sourceNodeId', 'targetNodeId'],
          },
        },
        required: ['edge'],
      },
      validate: (input) => {
        const edge = object(input, 'edge', 'graph.edge.connect');
        return {
          edge: {
            edgeId: field(edge, 'edgeId', 'edge.edgeId', 'graph.edge.connect'),
            sourceNodeId: field(
              edge,
              'sourceNodeId',
              'edge.sourceNodeId',
              'graph.edge.connect',
            ),
            targetNodeId: field(
              edge,
              'targetNodeId',
              'edge.targetNodeId',
              'graph.edge.connect',
            ),
          } satisfies GraphEdge,
        };
      },
      createRequest: (input) => new ConnectNodesCommand(input['edge'] as GraphEdge),
    },
    {
      name: 'graph.edge.list',
      summary: 'Every edge in a graph',
      kind: 'query',
      inputSchema: graphIdInput,
      validate: (input) => ({
        'graph-id': required(input, 'graph-id', 'graph.edge.list'),
      }),
      createRequest: (input) => new ListEdgesQuery(input['graph-id'] as string),
    },
  ];
}
