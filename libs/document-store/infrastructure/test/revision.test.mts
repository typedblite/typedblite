/**
 * Where a document's revision is read (ADR-016 D12): `get` and each search hit carry it; it is not a
 * facet and not a criterion; a document written before revisions reads as having none.
 */
import { describe, it, beforeAll } from 'vitest';
import assert from 'node:assert/strict';
import { SqliteEngine } from '@typedblite/runtime';
import { documentRevision, namespacedId, type StoredDocument } from '@typedblite/document-store-domain';
import { createDocumentStore } from '../src/lib/typedblite-document.repository.js';
import type { TypeDBLiteDocumentRepository } from '../src/lib/typedblite-document.repository.js';

const DOCUMENT: StoredDocument = {
  documentId: namespacedId('planning/revised'),
  title: 'Revised',
  kind: 'summary',
  path: 'docs/planning/revised.md',
  body: 'a body with the word marmalade',
  facets: [{ name: 'status', value: 'complete' }],
  tags: ['jam'],
};

describe('a document revision, read back', () => {
  let repository: TypeDBLiteDocumentRepository;
  let database: Awaited<ReturnType<typeof createDocumentStore>>['database'];

  beforeAll(async () => {
    const store = await createDocumentStore({ name: 'revision-test', engine: new SqliteEngine(':memory:') });
    repository = store.repository;
    database = store.database;
    await repository.add(DOCUMENT);
  });

  it('carries the revision the store calculated from the content, on get', async () => {
    const found = await repository.get(DOCUMENT.documentId);
    assert.equal(found?.revision, documentRevision(DOCUMENT));
    assert.match(found?.revision ?? '', /^1-[0-9a-f]{32}$/);
  });

  it('carries the same revision on a search hit, structural or full text', async () => {
    const expected = documentRevision(DOCUMENT);
    const byKind = await repository.search({ kind: 'summary' });
    const byText = await repository.search({ text: 'marmalade' });
    assert.equal(byKind.hits.find((h) => h.documentId === DOCUMENT.documentId)?.revision, expected);
    assert.equal(byText.hits[0]?.revision, expected);
  });

  it('is not a facet, so it is not in facets and a facet search cannot find it', async () => {
    const found = await repository.get(DOCUMENT.documentId);
    assert.deepEqual([...(found?.facets ?? [])], [{ name: 'status', value: 'complete' }]);
    const probe = await repository.search({
      facets: [{ name: 'revision', value: found?.revision ?? '' }],
    });
    assert.equal(probe.total, 0);
  });

  it('reads a document stored before revisions as having none, not as absent', async () => {
    const id = namespacedId('planning/old');
    await database.execute(`
      insert $d isa document,
        has doc-id "${id}", has doc-title "Old", has doc-kind "summary",
        has doc-path "docs/old.md", has doc-body "old marmalade";
    `);
    const found = await repository.get(id);
    assert.ok(found, 'an old document must not read back as missing');
    assert.equal(found.revision, undefined);
    assert.equal('revision' in found, false);
    const hit = (await repository.search({ text: 'old' })).hits.find((h) => h.documentId === id);
    assert.ok(hit);
    assert.equal(hit.revision, undefined);
  });

  it('gives the same revision to the same content on two separate stores', async () => {
    const other = await createDocumentStore({ name: 'revision-other', engine: new SqliteEngine(':memory:') });
    await other.repository.add(DOCUMENT);
    const here = await repository.get(DOCUMENT.documentId);
    const there = await other.repository.get(DOCUMENT.documentId);
    assert.ok(here?.revision);
    assert.equal(there?.revision, here.revision);
  });
});
