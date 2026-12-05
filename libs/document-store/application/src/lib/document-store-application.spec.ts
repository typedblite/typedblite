import { beforeEach, describe, expect, it } from 'vitest';
// 🔴 **Historical from 2026-09-01: there is no Jest in this repository any more.** The comments
// below argue for one runner over another — `tsx`/`node:test` against `ts-jest` — and that choice
// no longer exists: every suite runs under Vitest, with SWC supplying the `emitDecoratorMetadata`
// esbuild cannot and Node's real resolution supplying `node:sqlite`. The *reasoning* is kept
// because it is why the replacement had to satisfy both constraints at once, not because the
// split it describes is still real.
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Test } from '@nestjs/testing';
import {
  DEFAULT_LIST_LIMIT,
  DEFAULT_SEARCH_LIMIT,
  DocumentNotFoundError,
  namespacedId,
  type DocumentRepository,
  type StoredDocument,
} from '@typedblite/document-store-domain';

import { DocumentStoreApplicationModule } from './document-store-application.module.js';
import { DOCUMENT_REPOSITORY } from './document-repository.token.js';
import {
  AddDocumentCommand,
  CompactDocumentsCommand,
  GetDocumentQuery,
  ListDocumentsQuery,
  RemoveDocumentCommand,
  SearchDocumentsQuery,
  UpdateDocumentCommand,
} from './document-store-messages.js';

const document: StoredDocument = {
  documentId: namespacedId('planning/x/summary'),
  title: 'A summary',
  kind: 'summary',
  path: 'docs/planning/x/summary.md',
  body: '# A summary\n',
  facets: [],
  tags: [],
};

describe('DocumentStoreApplicationModule', () => {
  const stored = new Map<string, StoredDocument>();
  const repository: DocumentRepository = {
    add: async (input: StoredDocument) => {
      stored.set(input.documentId, input);
      return { diagnostics: [] };
    },
    get: async (id: string) => stored.get(id),
    // Compaction is storage maintenance; this fake stores in a Map and has no history to drop.
    compact: async () => ({
      documents: stored.size,
      revisionsBefore: 0,
      revisionsAfter: 0,
      removed: 0,
      bytesReclaimed: 0,
      reclaimed: false,
    }),
    // The application layer does not dispatch a search yet. The stub
    // implements the port in full anyway, because a partial double is how a port grows a method
    // that nothing notices is unimplemented.
    search: async () => ({ hits: [], total: 0, limit: DEFAULT_SEARCH_LIMIT }),
    remove: async (id: string) => void stored.delete(id),
    update: async (input: StoredDocument) => {
      if (!stored.has(input.documentId)) throw new DocumentNotFoundError(input.documentId);
      stored.set(input.documentId, input);
      return { changed: true, revision: '2-fake' };
    },
    list: async () => ({
      documents: [...stored.values()].map(({ body: _body, ...summary }) => summary),
      total: stored.size,
      limit: DEFAULT_LIST_LIMIT,
      offset: 0,
    }),
  };

  const context = async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DocumentStoreApplicationModule.withRepository({
          provide: DOCUMENT_REPOSITORY,
          useValue: repository,
        }),
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();
    return app;
  };

  beforeEach(() => stored.clear());

  it('routes AddDocumentCommand to the repository through the command bus', async () => {
    const app = await context();
    try {
      await app.get(CommandBus).execute(new AddDocumentCommand(document));
      expect(stored.get(document.documentId)).toEqual(document);
    } finally {
      await app.close();
    }
  });

  it('routes GetDocumentQuery through the query bus', async () => {
    const app = await context();
    try {
      await app.get(CommandBus).execute(new AddDocumentCommand(document));
      const found = await app
        .get(QueryBus)
        .execute(new GetDocumentQuery(document.documentId));
      expect(found).toEqual(document);
    } finally {
      await app.close();
    }
  });

  it('routes UpdateDocumentCommand and answers the repository\'s outcome', async () => {
    const app = await context();
    try {
      await app.get(CommandBus).execute(new AddDocumentCommand(document));
      const outcome = await app.get(CommandBus).execute(new UpdateDocumentCommand({ ...document, title: 'Changed' }));
      expect(outcome).toEqual({ changed: true, revision: '2-fake' });
      expect(stored.get(document.documentId)?.title).toBe('Changed');
    } finally {
      await app.close();
    }
  });

  it('refuses an UpdateDocumentCommand for a document that is not stored', async () => {
    const app = await context();
    try {
      await expect(app.get(CommandBus).execute(new UpdateDocumentCommand(document))).rejects.toBeInstanceOf(DocumentNotFoundError);
    } finally {
      await app.close();
    }
  });

  it('routes ListDocumentsQuery, SearchDocumentsQuery and the removal and compaction commands', async () => {
    const app = await context();
    try {
      await app.get(CommandBus).execute(new AddDocumentCommand(document));
      const listed = await app.get(QueryBus).execute(new ListDocumentsQuery());
      expect(listed).toMatchObject({ total: 1, limit: DEFAULT_LIST_LIMIT, offset: 0 });
      expect(listed.documents.map((d: { documentId: string }) => d.documentId)).toEqual([document.documentId]);
      const found = await app.get(QueryBus).execute(new SearchDocumentsQuery({ text: 'summary' }));
      expect(found).toEqual({ hits: [], total: 0, limit: DEFAULT_SEARCH_LIMIT });
      const compacted = await app.get(CommandBus).execute(new CompactDocumentsCommand());
      expect(compacted).toMatchObject({ documents: 1, reclaimed: false });
      await app.get(CommandBus).execute(new RemoveDocumentCommand(document.documentId));
      expect(stored.has(document.documentId)).toBe(false);
    } finally {
      await app.close();
    }
  });

  // 🔴 The handler publishes an event and takes EventBus by explicit token. A bare typed parameter
  // resolves here — ts-jest emits decorator metadata — and arrives `undefined` under tsx, which is
  // how graph-store lost 90 seconds to a timeout rather than an assertion.
  it('resolves every handler with no undefined dependency', async () => {
    const app = await context();
    try {
      for (const handler of [
        (await import('./document-store-handlers.js')).AddDocumentHandler,
        (await import('./document-store-handlers.js')).GetDocumentHandler,
      ]) {
        const instance = app.get(handler) as Record<string, unknown>;
        for (const [property, value] of Object.entries(instance)) {
          expect(value).not.toBeUndefined();
          expect(property).toBeTruthy();
        }
      }
    } finally {
      await app.close();
    }
  });
});
