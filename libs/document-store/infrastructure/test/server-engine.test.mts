/**
 * The document store on an engine it did not make (Phase 03 of the TypeDB server adapter, ADR-019 D7).
 *
 * 🔴 **An engine with no change log stands in for a TypeDB server.** A server keeps no change log, so full-text search
 * and compaction have nothing to work on. They refuse by name, with a code and a refusal's exit code, and everything
 * else (add, get, list, update, remove) works as before. A wrapper over `SqliteEngine` that hides `changeLog` is that
 * engine without a network; the same refusals are checked against a real server in `libs/acceptance`.
 *
 * 🔴 **And `@card(0..)` on the repeated attributes changes nothing locally.** TypeDB's `owns` allows one value by
 * default, so a document with two tags is refused at commit on a server. TypeDBLite does not enforce `@card`, so a
 * store written under the schema without it reopens under the schema with it and keeps every value.
 */
import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { openSchemaDatabase, type EmbeddedDatabase } from '@typedblite/node-host';
import { SqliteEngine } from '@typedblite/runtime';
import {
  DocumentStoreError,
  namespacedId,
  OperationUnavailableError,
  type StoredDocument,
} from '@typedblite/document-store-domain';
import {
  AddDocumentCommand,
  GetDocumentQuery,
  SearchDocumentsQuery,
} from '../../application/src/lib/document-store-messages.js';
import {
  openDocumentStore,
  readDocumentStoreSchema,
  TypeDBLiteDocumentRepository,
} from '../src/lib/typedblite-document.repository.js';

/** `SqliteEngine` with the change log hidden: the five methods of the port and its transaction, nothing more. */
const withoutChangeLog = (engine: SqliteEngine): EmbeddedDatabase => ({
  define: (schema) => engine.define(schema),
  execute: (query) => engine.execute(query),
  query: (query) => engine.query(query),
  persist: () => engine.persist(),
  close: () => engine.close(),
  transaction: (work) => engine.transaction(work),
});

const ADR: StoredDocument = {
  documentId: namespacedId('adr-019-a-typedb-server-adapter'),
  title: 'A TypeDB server adapter',
  kind: 'adr',
  path: 'docs/architecture/adr-019-a-typedb-server-adapter.md',
  body: 'The adapter speaks TypeDB over HTTP.',
  facets: [
    { name: 'date', value: '2026-12-12' },
    { name: 'status', value: 'accepted' },
  ],
  tags: ['server', 'typedb'],
};

const refusal = (operation: string) => (error: unknown) => {
  expect(error).toBeInstanceOf(OperationUnavailableError);
  expect(error).toBeInstanceOf(DocumentStoreError);
  const refused = error as OperationUnavailableError;
  expect(refused.code).toBe('operation-unavailable');
  expect(refused.exitCode).toBe(3);
  expect(refused.message).toContain(operation);
  expect(refused.message).toContain('TypeDB server');
  return true;
};

describe('the document store on an engine with no change log', () => {
  it('reads and writes as usual, and refuses search and compaction by name', async () => {
    const { database } = await openDocumentStore({ engine: withoutChangeLog(new SqliteEngine(':memory:')) });
    const repository = new TypeDBLiteDocumentRepository(database, undefined);
    try {
      await repository.add(ADR);
      expect(await repository.get(ADR.documentId)).toMatchObject({ ...ADR });
      expect((await repository.list({})).documents.map((document) => document.documentId)).toEqual([ADR.documentId]);
      await repository.update({ ...ADR, body: 'The adapter speaks TypeDB over HTTP, with its own client.' });
      expect((await repository.get(ADR.documentId))?.body).toContain('its own client');

      // Even a structural search refuses: answering only half of it would look like a full search that found less.
      await expect(repository.search({ text: 'adapter' })).rejects.toSatisfy(refusal('Full-text search'));
      await expect(repository.search({ tags: ['server'] })).rejects.toSatisfy(refusal('Full-text search'));
      await expect(repository.compact()).rejects.toSatisfy(refusal('Compacting revision history'));

      await repository.remove(ADR.documentId);
      expect(await repository.get(ADR.documentId)).toBeUndefined();
    } finally {
      await database.close();
    }
  });

  it('takes the engine through the runtime module, leaves it open, and refuses search through the bus', async () => {
    const barrel = (await import('../src/index.js')) as Record<string, unknown>;
    const DocumentStoreRuntimeModule = barrel[
      'DocumentStoreRuntimeModule'
    ] as typeof import('../src/lib/document-store-runtime.module.js').DocumentStoreRuntimeModule;
    let closed = 0;
    const inner = withoutChangeLog(new SqliteEngine(':memory:'));
    const engine: EmbeddedDatabase = { ...inner, close: async () => void closed++ };

    const moduleRef = await Test.createTestingModule({
      imports: [await DocumentStoreRuntimeModule.forRepository({ engine })],
    }).compile();
    const context = moduleRef.createNestApplication();
    await context.init();
    try {
      await context.get(CommandBus).execute(new AddDocumentCommand({ ...ADR, facets: [...ADR.facets], tags: [...ADR.tags] }));
      const found = await context.get(QueryBus).execute(new GetDocumentQuery(ADR.documentId));
      expect(found?.tags).toEqual(['server', 'typedb']);
      await expect(
        context.get(QueryBus).execute(new SearchDocumentsQuery({ text: 'adapter' })),
      ).rejects.toSatisfy(refusal('Full-text search'));
    } finally {
      await context.close();
    }
    // The caller made the engine, so the caller closes it.
    expect(closed).toBe(0);
    await inner.close();
  });
});

describe('the document store schema with @card(0..) on doc-facet and doc-tag', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('declares it, and TypeDBLite reports it only as information', async () => {
    expect(readDocumentStoreSchema()).toMatch(/owns doc-facet @card\(0\.\.\),/);
    expect(readDocumentStoreSchema()).toMatch(/owns doc-tag @card\(0\.\.\),/);
    const { database, report } = await openDocumentStore();
    expect(report.diagnostics.every((diagnostic) => diagnostic.severity === 3)).toBe(true);
    await database.close();
  });

  it('reopens a store written without it, keeps every value, and still searches by tag', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'document-card-'));
    dirs.push(dir);
    const file = join(dir, 'document-store.db');
    const before = readDocumentStoreSchema()
      .replace('owns doc-facet @card(0..),', 'owns doc-facet,')
      .replace('owns doc-tag @card(0..),', 'owns doc-tag,');
    expect(before).toMatch(/owns doc-facet,/);
    expect(before).toMatch(/owns doc-tag,/);

    const oldEngine = new SqliteEngine(file);
    const old = await openSchemaDatabase({ name: 'document-store', engine: oldEngine }, before);
    await new TypeDBLiteDocumentRepository(old.database, oldEngine).add(ADR);
    await old.database.close();

    const engine = new SqliteEngine(file);
    const { database } = await openDocumentStore({ engine });
    const repository = new TypeDBLiteDocumentRepository(database, engine);
    try {
      const reopened = await repository.get(ADR.documentId);
      expect(reopened?.tags).toEqual(['server', 'typedb']);
      expect(reopened?.facets).toEqual(ADR.facets);
      const result = await repository.search({ tags: ['server', 'typedb'] });
      expect(result.hits.map((hit) => hit.documentId)).toEqual([ADR.documentId]);
    } finally {
      await database.close();
    }
  });
});
