import type { Readable, Writable } from 'node:stream';

import type {
  CqrsToolRuntime,
  ToolEnvelope,
  ToolOperationDescriptor,
} from '@devx-micro/app-runtime';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
} from '@modelcontextprotocol/sdk/types.js';

/**
 * Which operations an agent may call.
 *
 * 🔴 **MCP is read-only unless told otherwise.** A store holds real documents and graphs, and an agent
 * must not be able to write to one by default, so the `read` tier offers the queries and the `write` tier,
 * opted into with `--mcp-write`, adds the commands. The line is the descriptor's own `kind`, the field that
 * already chooses the bus, so there is no second list of "safe" operations to keep in step: a new command
 * is write-tier the moment it exists, and cannot be a read by omission.
 */
export type McpTier = 'read' | 'write';

/**
 * The operations to offer as tools in a tier. Only an operation that declares an `inputSchema` can be a
 * tool, so one without is left out of both tiers rather than offered with a guessed shape.
 */
export function toolsFor(
  tier: McpTier,
  operations: readonly ToolOperationDescriptor[],
): ToolOperationDescriptor[] {
  return operations.filter(
    (operation) =>
      operation.inputSchema !== undefined && (tier === 'write' || operation.kind === 'query'),
  );
}

/** What a tool call answers: the operation's data as JSON text. A failure is an error result with its code. */
function toolResult(envelope: ToolEnvelope): CallToolResult {
  if (envelope.status === 'success') {
    return { content: [{ type: 'text', text: JSON.stringify(envelope.data ?? {}) }] };
  }
  const body = envelope.error ?? {
    code: 'INCOMPLETE',
    message: 'The operation did not finish.',
  };
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({ code: body.code, message: body.message, details: body.details }),
      },
    ],
  };
}

const refused = (message: string): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: message }],
});

export interface McpOptions {
  readonly runtime: CqrsToolRuntime;
  /** The list the runtime was built from, which carries the input schemas the runtime itself never reads. */
  readonly operations: readonly ToolOperationDescriptor[];
  readonly tier: McpTier;
}

/**
 * An MCP server over the data-store's operations: tools only, in one tier.
 *
 * Each tool is an operation, named as it is on every other transport (`document.search`, `graph.node.add`)
 * and described by the schema its descriptor declares. A call is dispatched through the one
 * `CqrsToolRuntime`, so it does what the same operation does on the CLI or over HTTP, and the server adds
 * only the tier.
 */
export function createMcpServer(options: McpOptions): Server {
  const { runtime, tier } = options;
  const tools = toolsFor(tier, options.operations);
  const offered = new Set(tools.map((tool) => tool.name));
  const known = new Set(options.operations.map((operation) => operation.name));

  const server = new Server(
    { name: 'data-store', version: '0.0.1' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((tool) => ({
      name: tool.name,
      description: tool.summary,
      inputSchema: tool.inputSchema as {
        type: 'object';
        properties?: Record<string, unknown>;
        required?: string[];
      },
      annotations: { readOnlyHint: tool.kind === 'query' },
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async ({ params }): Promise<CallToolResult> => {
    if (!offered.has(params.name)) {
      return refused(
        known.has(params.name)
          ? `'${params.name}' is not available in the read tier. Start data-store with --mcp --mcp-write to allow it.`
          : `There is no tool '${params.name}'.`,
      );
    }
    return toolResult(
      await runtime.dispatch(params.name, (params.arguments ?? {}) as Record<string, unknown>),
    );
  });

  return server;
}

/**
 * Serves MCP over stdio until the input ends. stdout carries the protocol, so nothing else may write to
 * it: the tool is built with Nest's logger off, and a failure is reported on stderr.
 */
export async function runMcpStdio(
  options: McpOptions,
  input: Readable = process.stdin,
  output: Writable = process.stdout,
): Promise<void> {
  const server = createMcpServer(options);
  const transport = new StdioServerTransport(input, output);
  const ended = new Promise<void>((resolve) => {
    transport.onclose = resolve;
    // The SDK's stdio transport does not notice its input ending; the process would wait for ever.
    input.once('end', () => void transport.close());
  });
  await server.connect(transport);
  await ended;
}
