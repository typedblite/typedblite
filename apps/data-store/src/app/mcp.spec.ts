import { describe, expect, it } from 'vitest';
import type { CqrsToolRuntime, ToolEnvelope } from '@devx-micro/app-runtime';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { dataStoreOperations } from './data-store-tool.js';
import { createMcpServer, toolsFor, type McpTier } from './mcp.js';

const QUERIES = ['document.get', 'document.list', 'document.search', 'graph.get', 'graph.list', 'graph.node.list', 'graph.edge.list'];

const success = (data: unknown): ToolEnvelope =>
  ({ status: 'success', data }) as unknown as ToolEnvelope;
const failure = (code: string, message: string): ToolEnvelope =>
  ({ status: 'error', error: { code, message } }) as unknown as ToolEnvelope;

async function connect(tier: McpTier, answer: ToolEnvelope = success({ ok: true })) {
  const calls: { name: string; input: Record<string, unknown> }[] = [];
  const runtime = {
    dispatch: async (name: string, input: Record<string, unknown>) => {
      calls.push({ name, input });
      return answer;
    },
  } as unknown as CqrsToolRuntime;
  const server = createMcpServer({ runtime, operations: dataStoreOperations(), tier });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'spec', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return { client, calls, close: () => client.close() };
}

describe('toolsFor', () => {
  const operations = dataStoreOperations();

  it('offers the queries in the read tier and every operation in the write tier', () => {
    expect(toolsFor('read', operations).map((tool) => tool.name).sort()).toEqual([...QUERIES].sort());
    expect(toolsFor('write', operations)).toHaveLength(operations.length);
  });

  it('keeps documentation.ingest out of the read tier and in the write tier', () => {
    expect(toolsFor('read', operations).map((tool) => tool.name)).not.toContain('documentation.ingest');
    expect(toolsFor('write', operations).map((tool) => tool.name)).toContain('documentation.ingest');
  });

  it('keeps the graph writes out of the read tier, and graph.list in it', () => {
    const read = toolsFor('read', operations).map((tool) => tool.name);
    const write = toolsFor('write', operations).map((tool) => tool.name);
    for (const name of ['graph.node.update', 'graph.edge.delete', 'graph.node.delete']) {
      expect(read).not.toContain(name);
      expect(write).toContain(name);
    }
    expect(read).toContain('graph.list');
  });

  it('offers a command only in the write tier, whatever its name', () => {
    const commands = operations.filter((operation) => operation.kind === 'command');
    expect(commands.length).toBeGreaterThan(0);
    const read = new Set(toolsFor('read', operations).map((tool) => tool.name));
    for (const command of commands) expect(read.has(command.name)).toBe(false);
  });

  it('leaves out an operation that declares no input schema, in both tiers', () => {
    const bare = { ...operations[0]!, name: 'bare.op', inputSchema: undefined };
    expect(toolsFor('write', [bare])).toEqual([]);
    expect(toolsFor('read', [{ ...bare, kind: 'query' }])).toEqual([]);
  });
});

describe('the MCP server', () => {
  it('lists the read tier as read-only tools with their schemas', async () => {
    const { client, close } = await connect('read');
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name).sort()).toEqual([...QUERIES].sort());
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.annotations?.readOnlyHint).toBe(true);
    }
    expect(tools.find((tool) => tool.name === 'document.search')?.inputSchema.required).toEqual(['criteria']);
    await close();
  });

  it('lists the commands too in the write tier, marked as not read-only', async () => {
    const { client, close } = await connect('write');
    const { tools } = await client.listTools();

    expect(tools).toHaveLength(dataStoreOperations().length);
    expect(tools.find((tool) => tool.name === 'document.add')?.annotations?.readOnlyHint).toBe(false);
    expect(tools.find((tool) => tool.name === 'document.get')?.annotations?.readOnlyHint).toBe(true);
    await close();
  });

  it('dispatches a call through the runtime and answers its data as JSON text', async () => {
    const { client, calls, close } = await connect('read', success({ hits: [] }));
    const result = await client.callTool({
      name: 'document.search',
      arguments: { criteria: { text: 'a' } },
    });

    expect(calls).toEqual([{ name: 'document.search', input: { criteria: { text: 'a' } } }]);
    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([{ type: 'text', text: '{"hits":[]}' }]);
    await close();
  });

  it('answers a failed operation as an error result carrying its code', async () => {
    const { client, close } = await connect('read', failure('INVALID_INPUT', 'needs criteria'));
    const result = await client.callTool({ name: 'document.search', arguments: {} });

    expect(result.isError).toBe(true);
    expect(JSON.parse((result.content as { text: string }[])[0]!.text)).toMatchObject({
      code: 'INVALID_INPUT',
      message: 'needs criteria',
    });
    await close();
  });

  it('answers an envelope with neither data nor error without crashing', async () => {
    const { client, close } = await connect('read', { status: 'error' } as unknown as ToolEnvelope);
    const result = await client.callTool({ name: 'graph.get', arguments: {} });

    expect(result.isError).toBe(true);
    expect((result.content as { text: string }[])[0]!.text).toContain('INCOMPLETE');
    await close();
  });

  it('refuses a command in the read tier without dispatching it, and says how to allow it', async () => {
    const { client, calls, close } = await connect('read');
    const result = await client.callTool({ name: 'document.add', arguments: {} });

    expect(result.isError).toBe(true);
    expect((result.content as { text: string }[])[0]!.text).toMatch(/not available in the read tier.*--mcp-write/);
    expect(calls).toEqual([]);
    await close();
  });

  it('refuses a tool that does not exist, in either tier', async () => {
    const { client, calls, close } = await connect('write');
    const result = await client.callTool({ name: 'nope', arguments: {} });

    expect(result.isError).toBe(true);
    expect((result.content as { text: string }[])[0]!.text).toBe("There is no tool 'nope'.");
    expect(calls).toEqual([]);
    await close();
  });
});
