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
  DeleteEdgeCommand,
  DeleteNodeCommand,
  GetGraphQuery,
  ListEdgesQuery,
  ListGraphsQuery,
  ListNodesQuery,
  UpdateNodeCommand,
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
  'graph.node.update': { node: { nodeId: 'n-1', graphId: 'g-1', label: 'Node', facets: [{ name: 'status', value: 'draft' }], revision: '2-abc' } },
  'graph.node.delete': { 'node-id': 'n-1' },
  'graph.node.list': { 'graph-id': 'g-1' },
  'graph.edge.connect': {
    edge: { edgeId: 'e-1', sourceNodeId: 'n-1', targetNodeId: 'n-2', label: 'extends' },
  },
  'graph.edge.delete': { 'edge-id': 'e-1' },
  'graph.edge.list': { 'graph-id': 'g-1' },
  'graph.list': { limit: 5, offset: 0 },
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
        DeleteEdgeCommand.name,
        DeleteNodeCommand.name,
        GetGraphQuery.name,
        ListEdgesQuery.name,
        ListGraphsQuery.name,
        ListNodesQuery.name,
        UpdateNodeCommand.name,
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
      'graph.node.add': { node: { nodeId: 'n', graphId: 'g', label: 'N', facets: [{ name: 'a', value: 'b' }], revision: '1-x' } },
      'graph.node.update': { node: { nodeId: 'n', graphId: 'g', label: 'N', facets: [{ name: 'a', value: 'b' }], revision: '1-x' } },
      'graph.node.delete': { 'node-id': 'n' },
      'graph.node.list': { 'graph-id': 'g', limit: 5, offset: 0 },
      'graph.edge.connect': { edge: { edgeId: 'e', sourceNodeId: 'a', targetNodeId: 'b', label: 'extends' } },
      'graph.edge.delete': { 'edge-id': 'e' },
      'graph.edge.list': { 'graph-id': 'g', limit: 5, offset: 0 },
      'graph.list': { limit: 5, offset: 0 },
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
      ['graph.node.update', 'command', UpdateNodeCommand],
      ['graph.node.delete', 'command', DeleteNodeCommand],
      ['graph.node.list', 'query', ListNodesQuery],
      ['graph.edge.connect', 'command', ConnectNodesCommand],
      ['graph.edge.delete', 'command', DeleteEdgeCommand],
      ['graph.edge.list', 'query', ListEdgesQuery],
      ['graph.list', 'query', ListGraphsQuery],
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

    it('declares a kind for every operation and dispatches all ten', async () => {
      const { commandBus, queryBus, tool } = runtime();

      for (const operation of operations) {
        await tool.dispatch(operation.name, VALID_INPUT[operation.name]);
      }

      expect(commandBus.received).toHaveLength(6);
      expect(queryBus.received).toHaveLength(4);
    });
  });

  describe('validation', () => {
    const errorFor = async (
      name: string,
      input: Record<string, unknown>,
    ): Promise<ToolEnvelope> => runtime().tool.dispatch(name, input);

    // `graph.list` takes only optional paging, so an empty payload is a valid call.
    it.each(Object.keys(VALID_INPUT).filter((name) => name !== 'graph.list'))(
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

    describe('the optional node and edge fields (ADR-016 D8)', () => {
      const node = (extra: Record<string, unknown>) => ({ node: { nodeId: 'n', graphId: 'g', label: 'N', ...extra } });

      it.each(['graph.node.add', 'graph.node.update'])('%s refuses facets that are not an array of name and value strings, by path', async (name) => {
        expect((await errorFor(name, node({ facets: 'status:draft' }))).error?.message).toContain("array 'node.facets'");
        expect((await errorFor(name, node({ facets: ['x'] }))).error?.message).toContain("'node.facets[0]'");
        expect((await errorFor(name, node({ facets: [{ name: '', value: 'x' }] }))).error?.message).toContain("'node.facets[0].name'");
        expect((await errorFor(name, node({ facets: [{ name: 'a', value: 3 }] }))).error?.message).toContain("'node.facets[0].value'");
      });

      it.each(['graph.node.add', 'graph.node.update'])('%s refuses a blank or non-string revision, by path', async (name) => {
        expect((await errorFor(name, node({ revision: ' ' }))).error?.message).toContain("'node.revision'");
        expect((await errorFor(name, node({ revision: 7 }))).error?.message).toContain('received a number');
      });

      it('graph.edge.connect refuses a blank or non-string label, by path', async () => {
        const edge = (label: unknown) => ({ edge: { edgeId: 'e', sourceNodeId: 'a', targetNodeId: 'b', label } });
        expect((await errorFor('graph.edge.connect', edge(' '))).error?.message).toContain("'edge.label'");
        expect((await errorFor('graph.edge.connect', edge(1))).error?.message).toContain("'edge.label'");
      });

      it('a node and an edge without the optional fields still validate, and build no empty keys', async () => {
        const { commandBus, tool } = runtime();
        await tool.dispatch('graph.node.update', node({}));
        await tool.dispatch('graph.edge.connect', { edge: { edgeId: 'e', sourceNodeId: 'a', targetNodeId: 'b' } });
        expect(commandBus.received[0]).toEqual(new UpdateNodeCommand({ nodeId: 'n', graphId: 'g', label: 'N' }));
        expect('facets' in (commandBus.received[0] as UpdateNodeCommand).node).toBe(false);
        expect('label' in (commandBus.received[1] as ConnectNodesCommand).edge).toBe(false);
      });

      it('carries facets and the revision through to the command', async () => {
        const { commandBus, tool } = runtime();
        await tool.dispatch('graph.node.update', VALID_INPUT['graph.node.update']);
        expect(commandBus.received[0]).toEqual(
          new UpdateNodeCommand({ nodeId: 'n-1', graphId: 'g-1', label: 'Node', facets: [{ name: 'status', value: 'draft' }], revision: '2-abc' }),
        );
      });
    });

    describe.each(['graph.node.list', 'graph.edge.list'] as const)('%s paging', (name) => {
      const Query = name === 'graph.node.list' ? ListNodesQuery : ListEdgesQuery;

      it('asks for the whole graph when it is given neither limit nor offset', async () => {
        const { queryBus, tool } = runtime();
        await tool.dispatch(name, { 'graph-id': 'g' });
        expect(queryBus.received[0]).toEqual(new Query('g'));
        expect((queryBus.received[0] as { page?: unknown }).page).toBeUndefined();
      });

      it('asks for a page when it is given either, and takes digit strings from a flag', async () => {
        const { queryBus, tool } = runtime();
        await tool.dispatch(name, { 'graph-id': 'g', limit: '3', offset: '1' });
        await tool.dispatch(name, { 'graph-id': 'g', offset: 4 });
        await tool.dispatch(name, { 'graph-id': 'g', limit: 9 });
        expect(queryBus.received).toEqual([
          new Query('g', { limit: 3, offset: 1 }),
          new Query('g', { offset: 4 }),
          new Query('g', { limit: 9 }),
        ]);
      });

      it('refuses a zero limit, a negative offset and a word', async () => {
        expect((await errorFor(name, { 'graph-id': 'g', limit: 0 })).error?.message).toContain("positive 'limit'");
        expect((await errorFor(name, { 'graph-id': 'g', offset: -1 })).error?.message).toContain("'offset' of zero or more");
        expect((await errorFor(name, { 'graph-id': 'g', limit: 'many' })).error?.message).toContain("whole number 'limit'");
      });
    });

    describe('graph.list', () => {
      it('takes no input at all, and digit strings from a flag', async () => {
        const { queryBus, tool } = runtime();
        expect((await tool.dispatch('graph.list', {})).status).toBe('success');
        await tool.dispatch('graph.list', { limit: '3', offset: '1' });
        expect(queryBus.received[1]).toEqual(new ListGraphsQuery({ limit: 3, offset: 1 }));
      });

      it('refuses a zero limit, a negative offset and a word', async () => {
        expect((await errorFor('graph.list', { limit: 0 })).error?.message).toContain("positive 'limit'");
        expect((await errorFor('graph.list', { offset: -1 })).error?.message).toContain("'offset' of zero or more");
        expect((await errorFor('graph.list', { limit: 'many' })).error?.message).toContain("whole number 'limit'");
      });
    });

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
