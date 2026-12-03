import { describe, expect, it } from 'vitest';
import {
  assertInputSchemaAgreesWithValidate,
  CqrsToolRuntime,
  TOOL_EXIT_CODES,
  type ToolBus,
} from '@devx-micro/app-runtime';

import {
  AddDocumentCommand,
  ListDocumentsQuery,
  UpdateDocumentCommand,
  GetDocumentQuery,
  RemoveDocumentCommand,
  SearchDocumentsQuery,
} from './document-store-messages.js';
import { createDocumentStoreToolOperations } from './document-store-tool-operations.js';

class RecordingBus implements ToolBus {
  public readonly received: unknown[] = [];
  public async execute(request: unknown): Promise<unknown> {
    this.received.push(request);
    return null;
  }
}

const DOCUMENT = {
  documentId: 'notes:planning/x/summary',
  title: 'A summary',
  kind: 'summary',
  path: 'docs/planning/x/summary.md',
  body: '# A summary\n',
  facets: [{ name: 'status', value: 'accepted' }],
  tags: ['governance'],
};

const VALID_INPUT: Record<string, Record<string, unknown>> = {
  'document.add': { document: DOCUMENT },
  'document.get': { 'document-id': DOCUMENT.documentId },
  'document.remove': { 'document-id': DOCUMENT.documentId },
  'document.search': { criteria: { text: 'replication', kind: 'adr' } },
  'document.update': { document: DOCUMENT },
  'document.list': { kind: 'adr', 'path-prefix': 'docs/', limit: 10, offset: 5 },
};

describe('createDocumentStoreToolOperations', () => {
  const operations = createDocumentStoreToolOperations();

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
        AddDocumentCommand.name,
        GetDocumentQuery.name,
        RemoveDocumentCommand.name,
        SearchDocumentsQuery.name,
        UpdateDocumentCommand.name,
        ListDocumentsQuery.name,
      ].sort(),
    );
  });

  it('names every operation uniquely and under the document. prefix', () => {
    const names = operations.map((operation) => operation.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((name) => name.startsWith('document.'))).toBe(true);
  });

  // 🔴 dispatch selects the bus from descriptor.kind, so a descriptor disagreeing with its
  // handler's decorator is listed correctly by --help and fails at dispatch. Listing is not
  // dispatching, and a test that inspects the list cannot tell them apart.
  describe('every operation declares an input schema that agrees with its validate', () => {
    const document = {
      documentId: 'demo:a',
      title: 'A',
      kind: 'note',
      path: 'a.md',
      body: '',
      facets: [{ name: 'status', value: 'draft' }],
      tags: ['x'],
    };
    const examples: Record<string, Record<string, unknown>> = {
      'document.add': { document },
      'document.get': { 'document-id': 'demo:a' },
      'document.remove': { 'document-id': 'demo:a' },
      'document.search': { criteria: { text: 'a' } },
      'document.update': { document },
      'document.list': { kind: 'adr', 'path-prefix': 'docs/', limit: 10, offset: 5 },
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
      ['document.add', 'command', AddDocumentCommand],
      ['document.get', 'query', GetDocumentQuery],
      ['document.remove', 'command', RemoveDocumentCommand],
      ['document.search', 'query', SearchDocumentsQuery],
      ['document.update', 'command', UpdateDocumentCommand],
      ['document.list', 'query', ListDocumentsQuery],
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

    it('dispatches all six, three on the command bus and three on the query bus', async () => {
      const { commandBus, queryBus, tool } = runtime();

      for (const operation of operations) {
        await tool.dispatch(operation.name, VALID_INPUT[operation.name]);
      }

      expect(commandBus.received).toHaveLength(3);
      expect(queryBus.received).toHaveLength(3);
    });
  });

  describe('validation', () => {
    const errorFor = (name: string, input: Record<string, unknown>) =>
      runtime().tool.dispatch(name, input);

    // `document.list` is the one operation whose empty payload is valid (the whole corpus, paged): its own spec is below.
    it.each(Object.keys(VALID_INPUT).filter((name) => name !== 'document.list'))(
      'rejects an empty payload for %s with a usable message',
      async (name) => {
        const envelope = await errorFor(name, {});

        expect(envelope.status).toBe('error');
        expect(envelope.error?.code).toBe('INVALID_INPUT');
        expect(envelope.exitCode).toBe(TOOL_EXIT_CODES.usage);
        expect(envelope.error?.message).toContain(name);
      },
    );

    // 🔴 The reason validate exists on this surface: `document` is a nested object, and an
    // `as StoredDocument` cast would hand `{}` straight to a TypeQLite insert.
    it('names the missing nested field of a document', async () => {
      const envelope = await errorFor('document.add', {
        document: { ...DOCUMENT, title: undefined },
      });

      expect(envelope.error?.message).toContain("'document.title'");
      expect(envelope.error?.message).toContain('received nothing');
    });

    // 🔴 Refused by name, not dropped: a field that is silently ignored is a caller believing it took effect.
    it('refuses a supplied revision, naming it', async () => {
      const envelope = await errorFor('document.add', {
        document: { ...DOCUMENT, revision: '1-0123456789abcdef0123456789abcdef' },
      });

      expect(envelope.error?.message).toContain('document.revision');
      expect(envelope.error?.message).toContain('calculates it');
    });

    it('document.update refuses a supplied revision, naming it, as add does', async () => {
      const envelope = await errorFor('document.update', {
        document: { ...DOCUMENT, revision: '1-0123456789abcdef0123456789abcdef' },
      });

      expect(envelope.error?.message).toContain('document.update');
      expect(envelope.error?.message).toContain('document.revision');
      expect(envelope.error?.message).toContain('calculates it');
    });

    it('document.update names a missing nested field like add does', async () => {
      const envelope = await errorFor('document.update', { document: { ...DOCUMENT, title: undefined } });

      expect(envelope.error?.message).toContain("'document.title'");
    });

    it.each([
      [{ limit: 0 }, "positive 'limit'"],
      [{ limit: 1.5 }, "whole number 'limit'"],
      [{ limit: 'many' }, "whole number 'limit'"],
      [{ offset: -1 }, "'offset' of zero or more"],
      [{ kind: 3 }, "string 'kind'"],
      [{ 'path-prefix': 3 }, "string 'path-prefix'"],
    ])('document.list refuses %j', async (input, expected) => {
      const envelope = await errorFor('document.list', input);

      expect(envelope.error?.code).toBe('INVALID_INPUT');
      expect(envelope.error?.message).toContain(expected);
    });

    it('document.list reads a limit and an offset given as digits, as a CLI flag gives them', async () => {
      const { queryBus, tool } = runtime();

      await tool.dispatch('document.list', { limit: '5', offset: '2' });

      expect(queryBus.received[0]).toEqual(new ListDocumentsQuery({ limit: 5, offset: 2 }));
    });

    it('document.list takes no input at all, which is the whole corpus', async () => {
      const { queryBus, tool } = runtime();

      const envelope = await tool.dispatch('document.list', {});

      expect(envelope.status).toBe('success');
      expect(queryBus.received[0]).toEqual(new ListDocumentsQuery({}));
    });

    it('accepts an empty body but refuses an absent one', async () => {
      const { tool } = runtime();

      const empty = await tool.dispatch('document.add', {
        document: { ...DOCUMENT, body: '' },
      });
      const absent = await errorFor('document.add', {
        document: { ...DOCUMENT, body: undefined },
      });

      expect(empty.status).toBe('success');
      expect(absent.error?.message).toContain('An empty string is valid');
    });

    // 🔴 The index, not just the field. `facets[1].value` is actionable; "invalid input" is not.
    it('names the array index of a bad facet', async () => {
      const envelope = await errorFor('document.add', {
        document: {
          ...DOCUMENT,
          facets: [{ name: 'status', value: 'ok' }, { name: 'date' }],
        },
      });

      expect(envelope.error?.message).toContain("'document.facets[1].value'");
    });

    it('names the array index of a bad tag', async () => {
      const envelope = await errorFor('document.add', {
        document: { ...DOCUMENT, tags: ['fine', ''] },
      });

      expect(envelope.error?.message).toContain("'document.tags[1]'");
    });

    it('defaults facets and tags to empty rather than demanding them', async () => {
      const { commandBus, tool } = runtime();

      await tool.dispatch('document.add', {
        document: { ...DOCUMENT, facets: undefined, tags: undefined },
      });

      const command = commandBus.received[0] as AddDocumentCommand;
      expect(command.document.facets).toEqual([]);
      expect(command.document.tags).toEqual([]);
    });

    it('refuses a non-object where criteria are required', async () => {
      const envelope = await errorFor('document.search', { criteria: 'replication' });

      expect(envelope.error?.message).toContain("an object 'criteria'");
      expect(envelope.error?.message).toContain('received a string');
    });

    // 🔴 At the transport, not only in the domain. `assertCriteriaAreUsable` throws a
    // `DocumentStoreError`, which `dispatch` reports as a generic `HANDLER_FAILURE` at exit 1 — so
    // a caller branching on `error.code` could not tell "you asked nothing" from "the store broke".
    it('refuses empty criteria as INVALID_INPUT, not as a handler failure', async () => {
      const envelope = await errorFor('document.search', { criteria: {} });

      expect(envelope.error?.code).toBe('INVALID_INPUT');
      expect(envelope.exitCode).toBe(TOOL_EXIT_CODES.usage);
      expect(envelope.error?.message).toContain('at least one of');
    });

    it('accepts criteria carrying only tags', async () => {
      const { queryBus, tool } = runtime();

      const envelope = await tool.dispatch('document.search', {
        criteria: { tags: ['governance'] },
      });

      expect(envelope.status).toBe('success');
      expect(queryBus.received).toHaveLength(1);
    });

    it('refuses a non-numeric search limit', async () => {
      const envelope = await errorFor('document.search', {
        criteria: { text: 'x', limit: 'ten' },
      });

      expect(envelope.error?.message).toContain("'criteria.limit'");
    });

    // 🔴 Described, never echoed. A document body is the largest payload here, and these payloads
    // replicate — the same reason ADR-004 D4 keeps attribute values out of execution diagnostics.
    it('describes a rejected value without quoting it', async () => {
      const envelope = await errorFor('document.get', {
        'document-id': ['super-secret-id'],
      });

      expect(envelope.error?.message).toContain('received an array');
      expect(envelope.error?.message).not.toContain('super-secret-id');
    });
  });

  describe('a valid payload builds a populated message', () => {
    it('carries every field of a document through to the command', async () => {
      const { commandBus, tool } = runtime();

      await tool.dispatch('document.add', VALID_INPUT['document.add']);

      expect(commandBus.received[0]).toEqual(new AddDocumentCommand(DOCUMENT as never));
    });

    it('carries search criteria through, dropping undeclared keys', async () => {
      const { queryBus, tool } = runtime();

      await tool.dispatch('document.search', {
        criteria: { text: 'replication', unexpected: 'ignored' },
      });

      expect(queryBus.received[0]).toEqual(
        new SearchDocumentsQuery({ text: 'replication', tags: [], facets: [] }),
      );
    });
  });
});
