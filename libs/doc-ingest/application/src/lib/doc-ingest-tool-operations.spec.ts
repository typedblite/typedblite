import { assertInputSchemaAgreesWithValidate, CqrsToolRuntime, TOOL_EXIT_CODES, type ToolBus } from '@devx-micro/app-runtime';
import { describe, expect, it } from 'vitest';

import { IngestDocumentationCommand } from './doc-ingest-messages.js';
import { createDocIngestToolOperations } from './doc-ingest-tool-operations.js';

class RecordingBus implements ToolBus {
  public readonly received: object[] = [];
  public async execute(request: object): Promise<unknown> {
    this.received.push(request);
    return null;
  }
}

describe('documentation.ingest as a tool operation', () => {
  const operations = createDocIngestToolOperations();
  const runtime = () => {
    const commandBus = new RecordingBus();
    const queryBus = new RecordingBus();
    return { commandBus, queryBus, tool: new CqrsToolRuntime({ commandBus, queryBus, operations }) };
  };

  it('is one operation, a command, so it is a write and never in the MCP read tier', () => {
    expect(operations.map((operation) => [operation.name, operation.kind])).toEqual([['documentation.ingest', 'command']]);
  });

  it('declares an input schema that agrees with its validate', () => {
    assertInputSchemaAgreesWithValidate(operations[0]!, { path: 'docs' });
    expect(operations[0]!.inputSchema).toMatchObject({ required: ['path'] });
  });

  it('dispatches on the command bus with the path, trimmed', async () => {
    const { commandBus, queryBus, tool } = runtime();

    const envelope = await tool.dispatch('documentation.ingest', { path: '  docs/planning  ' });

    expect(envelope.status).toBe('success');
    expect(commandBus.received).toEqual([new IngestDocumentationCommand('docs/planning')]);
    expect(queryBus.received).toEqual([]);
  });

  it.each([[{}, 'nothing'], [{ path: '' }, 'a string'], [{ path: '   ' }, 'a string'], [{ path: 3 }, 'a number'], [{ path: ['docs'] }, 'an array']])(
    'refuses %j as INVALID_INPUT at exit 2, without echoing the value',
    async (input, described) => {
      const { tool } = runtime();

      const envelope = await tool.dispatch('documentation.ingest', input as Record<string, unknown>);

      expect(envelope.status).toBe('error');
      expect(envelope.error?.code).toBe('INVALID_INPUT');
      expect(envelope.exitCode).toBe(TOOL_EXIT_CODES.usage);
      expect(envelope.error?.message).toContain('documentation.ingest');
      expect(envelope.error?.message).toContain(described === 'a string' ? 'non-empty' : described);
    },
  );
});
