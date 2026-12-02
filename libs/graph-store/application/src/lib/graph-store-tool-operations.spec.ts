import { describe, expect, it } from 'vitest';
import {
  assertInputSchemaAgreesWithValidate,
  CqrsToolRuntime,
  TOOL_EXIT_CODES,
  type ToolBus,
  type ToolEnvelope,
} from '@devx-micro/app-runtime';

import {
  AddNodeCommand,
  ConnectNodesCommand,
  CreateGraphCommand,
  DeleteNodeCommand,
  GetGraphQuery,
  ListEdgesQuery,
  ListNodesQuery,
} from './graph-store-messages.js';
import { createGraphStoreToolOperations } from './graph-store-tool-operations.js';

/** Records what it was handed, so a test can ask which bus a request actually reached. */
class RecordingBus implements ToolBus {
  public readonly received: unknown[] = [];

  public async execute(request: unknown): Promise<unknown> {
    this.received.push(request);
    return null;
  }
}

/** A payload each operation accepts, so every one can be driven end to end. */
const VALID_INPUT: Record<string, Record<string, unknown>> = {
  'graph.create': { graph: { graphId: 'g-1', graphName: 'First' } },
  'graph.get': { 'graph-id': 'g-1' },
  'graph.node.add': { node: { nodeId: 'n-1', graphId: 'g-1', label: 'Node' } },
  'graph.node.delete': { 'node-id': 'n-1' },
  'graph.node.list': { 'graph-id': 'g-1' },
  'graph.edge.connect': {
    edge: { edgeId: 'e-1', sourceNodeId: 'n-1', targetNodeId: 'n-2' },
  },
  'graph.edge.list': { 'graph-id': 'g-1' },
};

describe('createGraphStoreToolOperations', () => {
  const operations = createGraphStoreToolOperations();

  const runtime = () => {
    const commandBus = new RecordingBus();
    const queryBus = new RecordingBus();
    return {
      commandBus,
      queryBus,
      tool: new CqrsToolRuntime({ commandBus, queryBus, operations }),
    };
  };

  it('covers every message — an omitted descriptor is an operation no transport can reach', () => {
    const built = operations.map((operation) => {
      const input = operation.validate
        ? operation.validate(VALID_INPUT[operation.name])
        : VALID_INPUT[operation.name];
      return (operation.createRequest(input) as object).constructor.name;
    });

    expect(built.sort()).toEqual(
      [
        AddNodeCommand.name,
        ConnectNodesCommand.name,
        CreateGraphCommand.name,
        DeleteNodeCommand.name,
        GetGraphQuery.name,
        ListEdgesQuery.name,
        ListNodesQuery.name,
      ].sort(),
    );
  });

  it('names every operation uniquely and under the graph. prefix', () => {
    const names = operations.map((operation) => operation.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((name) => name.startsWith('graph.'))).toBe(true);
  });

  // 🔴 The test the feature exists for. `dispatch` selects the bus from `descriptor.kind`, so a
  // descriptor disagreeing with its handler's decorator is listed correctly by `--help` and fails
  // at dispatch — a command declared on the query bus is found only by running every documented
  // operation. Listing is not dispatching, and a test that inspects the
  // list cannot tell the two apart.
  describe('every operation declares an input schema that agrees with its validate', () => {
    const examples: Record<string, Record<string, unknown>> = {
      'graph.create': { graph: { graphId: 'g', graphName: 'G' } },
      'graph.get': { 'graph-id': 'g' },
      'graph.node.add': { node: { nodeId: 'n', graphId: 'g', label: 'N' } },
      'graph.node.delete': { 'node-id': 'n' },
      'graph.node.list': { 'graph-id': 'g' },
      'graph.edge.connect': { edge: { edgeId: 'e', sourceNodeId: 'a', targetNodeId: 'b' } },
      'graph.edge.list': { 'graph-id': 'g' },
    };

    for (const operation of operations) {
      it(operation.name, () => {
        expect(operation.inputSchema).toBeDefined();
        assertInputSchemaAgreesWithValidate(operation, examples[operation.name]!);
      });
    }
  });

  describe('every operation reaches a handler through the right bus', () => {
    it.each([
      ['graph.create', 'command', CreateGraphCommand],
      ['graph.get', 'query', GetGraphQuery],
      ['graph.node.add', 'command', AddNodeCommand],
      ['graph.node.delete', 'command', DeleteNodeCommand],
      ['graph.node.list', 'query', ListNodesQuery],
      ['graph.edge.connect', 'command', ConnectNodesCommand],
      ['graph.edge.list', 'query', ListEdgesQuery],
    ] as const)('dispatches %s on the %s bus', async (name, kind, Message) => {
      const { commandBus, queryBus, tool } = runtime();

      const envelope = await tool.dispatch(name, VALID_INPUT[name]);

      expect(envelope.status).toBe('success');
      const expected = kind === 'command' ? commandBus : queryBus;
      const other = kind === 'command' ? queryBus : commandBus;
      expect(expected.received).toHaveLength(1);
      expect(expected.received[0]).toBeInstanceOf(Message);
      expect(other.received).toHaveLength(0);
    });

    it('declares a kind for every operation and dispatches all seven', async () => {
      const { commandBus, queryBus, tool } = runtime();

      for (const operation of operations) {
        await tool.dispatch(operation.name, VALID_INPUT[operation.name]);
      }

      expect(commandBus.received).toHaveLength(4);
      expect(queryBus.received).toHaveLength(3);
    });
  });

  describe('validation', () => {
    const errorFor = async (
      name: string,
      input: Record<string, unknown>,
    ): Promise<ToolEnvelope> => runtime().tool.dispatch(name, input);

    it.each(Object.keys(VALID_INPUT))(
      'rejects an empty payload for %s with a usable message, not a stack trace',
      async (name) => {
        const envelope = await errorFor(name, {});

        expect(envelope.status).toBe('error');
        expect(envelope.error?.code).toBe('INVALID_INPUT');
        expect(envelope.exitCode).toBe(TOOL_EXIT_CODES.usage);
        expect(envelope.error?.message).toContain(name);
        expect(envelope.error?.message).toContain('received nothing');
      },
    );

    it('names the missing nested field rather than the whole object', async () => {
      const envelope = await errorFor('graph.node.add', {
        node: { nodeId: 'n-1', graphId: 'g-1' },
      });

      expect(envelope.error?.message).toContain("'node.label'");
    });

    // The cast the other four contexts use would accept this and hand `undefined` to a TypeQLite
    // insert. Building the domain object field by field is what makes it an input error instead.
    it('refuses an object whose fields are the wrong type', async () => {
      const envelope = await errorFor('graph.create', {
        graph: { graphId: 42, graphName: 'First' },
      });

      expect(envelope.error?.message).toContain("'graph.graphId'");
      expect(envelope.error?.message).toContain('received a number');
    });

    it('refuses a non-object where an object is required', async () => {
      const envelope = await errorFor('graph.edge.connect', { edge: 'e-1' });

      expect(envelope.error?.message).toContain("an object 'edge'");
      expect(envelope.error?.message).toContain('received a string');
    });

    it('refuses a blank string rather than passing it to the domain', async () => {
      const envelope = await errorFor('graph.get', { 'graph-id': '   ' });

      expect(envelope.error?.code).toBe('INVALID_INPUT');
    });

    // 🔴 Says what arrived without echoing it. These payloads replicate, and ADR-004 D4 keeps
    // attribute values out of anything that travels — the same reason diagnostics carry ranges.
    it('describes a rejected value without quoting it', async () => {
      const envelope = await errorFor('graph.get', {
        'graph-id': ['super-secret'],
      });

      expect(envelope.error?.message).toContain('received an array');
      expect(envelope.error?.message).not.toContain('super-secret');
    });
  });

  describe('a valid payload builds a populated message', () => {
    it('carries every field of a domain object through to the command', async () => {
      const { commandBus, tool } = runtime();

      await tool.dispatch('graph.node.add', VALID_INPUT['graph.node.add']);

      expect(commandBus.received[0]).toEqual(
        new AddNodeCommand({ nodeId: 'n-1', graphId: 'g-1', label: 'Node' }),
      );
    });

    it('passes a scalar through rather than silently defaulting it', async () => {
      const { queryBus, tool } = runtime();

      await tool.dispatch('graph.node.list', { 'graph-id': 'g-other' });

      expect(queryBus.received[0]).toEqual(new ListNodesQuery('g-other'));
    });

    /**
     * 🔴 **This used to assert the opposite, and the old behaviour was the defect.** An undeclared
     * key was dropped in silence, so a caller who mistyped an *optional* argument had every
     * required one satisfied, got `status: "success"`, and ran an operation missing the argument
     * they thought they had passed. A push that named its parent step ran as a root push that way.
     */
    it('refuses input the operation does not declare, rather than dropping it', async () => {
      const { queryBus, tool } = runtime();

      const envelope = await tool.dispatch('graph.get', {
        'graph-id': 'g-1',
        unexpected: 'ignored',
      });

      expect(envelope.status).toBe('error');
      expect(envelope.error?.code).toBe('INVALID_INPUT');
      expect(envelope.error?.message).toContain("'unexpected'");
      // Nothing reached the bus: a refused input is not a dispatch.
      expect(queryBus.received).toEqual([]);
    });

    it('still passes a declared key through untouched', async () => {
      const { queryBus, tool } = runtime();

      await tool.dispatch('graph.get', { 'graph-id': 'g-1' });

      expect(queryBus.received[0]).toEqual(new GetGraphQuery('g-1'));
    });
  });
});
