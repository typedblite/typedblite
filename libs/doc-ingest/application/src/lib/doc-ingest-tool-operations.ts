import { TOOL_EXIT_CODES, ToolRuntimeError, type ToolOperationDescriptor } from '@devx-micro/app-runtime';

import { IngestDocumentationCommand } from './doc-ingest-messages.js';

const invalid = (message: string): never => {
  throw new ToolRuntimeError('INVALID_INPUT', message, TOOL_EXIT_CODES.usage);
};

const describe = (value: unknown): string => (value === undefined ? 'nothing' : value === null ? 'null' : Array.isArray(value) ? 'an array' : `a ${typeof value}`);

/**
 * The `doc-ingest` tool surface: one operation, `documentation.ingest`, with one `path` (ADR-016 D1, Q1).
 *
 * 🔴 **A command, so it is a write and the MCP read-only tier never lists it.** The tier follows the descriptor's `kind`; there is
 * no list to forget it on. The path is data to be refused by the reader, not validated against the file system here.
 */
export function createDocIngestToolOperations(): readonly ToolOperationDescriptor[] {
  return [
    {
      name: 'documentation.ingest',
      summary:
        'Read the Markdown under a path (a file or a folder) into the document store: add new, update changed, leave identical, retire what a folder no longer holds. Problems are reported, not fatal',
      kind: 'command',
      inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      validate: (input) => {
        const path = input['path'];
        if (typeof path !== 'string' || path.trim() === '') {
          invalid(`documentation.ingest needs a non-empty string 'path'; received ${describe(path)}.`);
        }
        return { path: (path as string).trim() };
      },
      createRequest: (input) => new IngestDocumentationCommand(input['path'] as string),
    },
  ];
}
