import {
  TOOL_EXIT_CODES,
  ToolRuntimeError,
  type OperationInputSchema,
  type ToolOperationDescriptor,
} from '@devx-micro/app-runtime';
import type { Graph, GraphEdge, GraphNode, NodeFacet } from '@typedblite/graph-store-domain';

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

/** An optional string field: absent is fine, anything but a non-blank string is refused by the path the caller typed. */
function optionalField(source: Record<string, unknown>, key: string, path: string, operation: string): string | undefined {
  const value = source[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') {
    return invalid(`${operation} needs a non-empty string '${path}' when it is given; received ${describe(value)}.`);
  }
  return value;
}

/** The optional `facets` of a node: an array of `{ name, value }`, each a string. */
function facetsOf(source: Record<string, unknown>, operation: string): readonly NodeFacet[] | undefined {
  const raw = source['facets'];
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return invalid(`${operation} needs an array 'node.facets' when it is given; received ${describe(raw)}.`);
  return raw.map((entry: unknown, index) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      return invalid(`${operation} needs an object 'node.facets[${index}]'; received ${describe(entry)}.`);
    }
    const facet = entry as Record<string, unknown>;
    const name = facet['name'];
    const value = facet['value'];
    if (typeof name !== 'string' || name.trim() === '') {
      return invalid(`${operation} needs a non-empty string 'node.facets[${index}].name'; received ${describe(name)}.`);
    }
    if (typeof value !== 'string') {
      return invalid(`${operation} needs a string 'node.facets[${index}].value'; received ${describe(value)}.`);
    }
    return { name, value };
  });
}

/** The node object both `graph.node.add` and `graph.node.update` take, read once so they agree. */
function nodeFrom(input: Record<string, unknown>, operation: string): GraphNode {
  const node = object(input, 'node', operation);
  const facets = facetsOf(node, operation);
  const revision = optionalField(node, 'revision', 'node.revision', operation);
  return {
    nodeId: field(node, 'nodeId', 'node.nodeId', operation),
    graphId: field(node, 'graphId', 'node.graphId', operation),
    label: field(node, 'label', 'node.label', operation),
    ...(facets === undefined ? {} : { facets }),
    ...(revision === undefined ? {} : { revision }),
  };
}

function wholeNumber(source: Record<string, unknown>, key: string, operation: string): number | undefined {
  const raw = source[key];
  if (raw === undefined) return undefined;
  // A CLI flag (`--limit 5`) arrives as text, so digits are a number too; anything else is still refused.
  const value = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return invalid(`${operation} needs a whole number '${key}'; received ${describe(raw)}.`);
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
const nodeInput: OperationInputSchema = {
  type: 'object',
  properties: {
    node: {
      type: 'object',
      properties: {
        nodeId: text,
        graphId: text,
        label: text,
        facets: {
          type: 'array',
          items: { type: 'object', properties: { name: text, value: text }, required: ['name', 'value'] },
        },
        revision: text,
      },
      required: ['nodeId', 'graphId', 'label'],
    },
  },
  required: ['node'],
};
const graphIdInput: OperationInputSchema = {
  type: 'object',
  properties: { 'graph-id': text },
  required: ['graph-id'],
};
const pagedGraphIdInput: OperationInputSchema = {
  type: 'object',
  properties: { 'graph-id': text, limit: { type: 'number' }, offset: { type: 'number' } },
  required: ['graph-id'],
};

const PAGED_SUMMARY = (what: 'node' | 'edge'): string =>
  `Every ${what} in a graph as an array, or, given a 'limit' or an 'offset', one page of them in id order with the total`;

/** `limit` and `offset` of a paged list, checked as `graph.list` checks them; absent when the caller sent neither. */
function pageOf(input: Record<string, unknown>, operation: string): Record<string, number> {
  const limit = wholeNumber(input, 'limit', operation);
  const offset = wholeNumber(input, 'offset', operation);
  if (limit !== undefined && limit <= 0) invalid(`${operation} needs a positive 'limit'; received ${limit}.`);
  if (offset !== undefined && offset < 0) invalid(`${operation} needs an 'offset' of zero or more; received ${offset}.`);
  return { ...(limit === undefined ? {} : { limit }), ...(offset === undefined ? {} : { offset }) };
}

/** A page only when the caller asked for one: a list with neither input answers the whole array, as it always did. */
function pageFrom(input: Record<string, unknown>): { limit?: number; offset?: number } | undefined {
  if (input['limit'] === undefined && input['offset'] === undefined) return undefined;
  return {
    ...(input['limit'] === undefined ? {} : { limit: input['limit'] as number }),
    ...(input['offset'] === undefined ? {} : { offset: input['offset'] as number }),
  };
}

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
        'Add a node to a graph, with optional facets and the revision it was projected from, publishing what the engine reported while writing it',
      kind: 'command',
      inputSchema: nodeInput,
      validate: (input) => ({ node: nodeFrom(input, 'graph.node.add') }),
      createRequest: (input) => new AddNodeCommand(input['node'] as GraphNode),
    },
    {
      name: 'graph.node.update',
      summary:
        "Replace a node's label, facets and revision in one transaction, leaving every edge that touches it alone. Refuses a node that is not stored",
      kind: 'command',
      inputSchema: nodeInput,
      validate: (input) => ({ node: nodeFrom(input, 'graph.node.update') }),
      createRequest: (input) => new UpdateNodeCommand(input['node'] as GraphNode),
    },
    {
      name: 'graph.node.delete',
      summary: 'Remove a node by id, and every edge that touches it',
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
      summary: PAGED_SUMMARY('node'),
      kind: 'query',
      inputSchema: pagedGraphIdInput,
      validate: (input) => ({
        'graph-id': required(input, 'graph-id', 'graph.node.list'),
        ...pageOf(input, 'graph.node.list'),
      }),
      createRequest: (input) => new ListNodesQuery(input['graph-id'] as string, pageFrom(input)),
    },
    {
      name: 'graph.edge.connect',
      summary:
        'Connect two nodes with a directed edge, optionally labelled — a relation, so role players are exercised',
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
              label: text,
            },
            required: ['edgeId', 'sourceNodeId', 'targetNodeId'],
          },
        },
        required: ['edge'],
      },
      validate: (input) => {
        const edge = object(input, 'edge', 'graph.edge.connect');
        const label = optionalField(edge, 'label', 'edge.label', 'graph.edge.connect');
        return {
          edge: {
            ...(label === undefined ? {} : { label }),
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
      summary: PAGED_SUMMARY('edge'),
      kind: 'query',
      inputSchema: pagedGraphIdInput,
      validate: (input) => ({
        'graph-id': required(input, 'graph-id', 'graph.edge.list'),
        ...pageOf(input, 'graph.edge.list'),
      }),
      createRequest: (input) => new ListEdgesQuery(input['graph-id'] as string, pageFrom(input)),
    },
    {
      name: 'graph.edge.delete',
      summary: 'Remove one edge by id and nothing else. Refuses an edge that is not stored',
      kind: 'command',
      inputSchema: {
        type: 'object',
        properties: { 'edge-id': text },
        required: ['edge-id'],
      },
      validate: (input) => ({
        'edge-id': required(input, 'edge-id', 'graph.edge.delete'),
      }),
      createRequest: (input) => new DeleteEdgeCommand(input['edge-id'] as string),
    },
    {
      name: 'graph.list',
      summary: 'Page through the graphs, in id order',
      kind: 'query',
      inputSchema: {
        type: 'object',
        properties: { limit: { type: 'number' }, offset: { type: 'number' } },
      },
      validate: (input) => {
        const limit = wholeNumber(input, 'limit', 'graph.list');
        const offset = wholeNumber(input, 'offset', 'graph.list');
        if (limit !== undefined && limit <= 0) invalid(`graph.list needs a positive 'limit'; received ${limit}.`);
        if (offset !== undefined && offset < 0) invalid(`graph.list needs an 'offset' of zero or more; received ${offset}.`);
        return {
          ...(limit === undefined ? {} : { limit }),
          ...(offset === undefined ? {} : { offset }),
        };
      },
      createRequest: (input) =>
        new ListGraphsQuery({
          ...(input['limit'] === undefined ? {} : { limit: input['limit'] as number }),
          ...(input['offset'] === undefined ? {} : { offset: input['offset'] as number }),
        }),
    },
  ];
}
