/**
 * DocumentStore against TypeDBLite — proven on **this repository's real files**.
 *
 * 🔴 The corpus is 225 documents of wildly different shapes sitting on disk. A store proven on
 * hand-written samples is proven against the author's idea of a document, which is precisely the
 * mistake `singularity`'s store made four times: its first real use of the read path found it 175
 * documents short.
 */
import { describe, it, beforeAll } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDocumentStore } from '../src/lib/typedblite-document.repository.js';
import type { TypeDBLiteDocumentRepository } from '../src/lib/typedblite-document.repository.js';
import { SqliteEngine } from '@typedblite/runtime';
import {
  namespacedId,
  type StoredDocument,
} from '@typedblite/document-store-domain';

// Four levels up from `libs/platform/document-store/infrastructure`.
// A snapshot of real documents from lean-agile-os (dev, Dec 1 2026), kept at their original paths so
// each fixture's `path` below still names where it came from.
const REPO_ROOT = join(import.meta.dirname, 'fixtures', 'corpus');
const read = (relative: string) =>
  readFileSync(join(REPO_ROOT, relative), 'utf8');

const titleOf = (markdown: string) =>
  markdown.split('\n').find((line) => line.startsWith('# '))?.slice(2).trim() ?? '';

describe('TypeDBLiteDocumentRepository', () => {
  let repository: TypeDBLiteDocumentRepository;

  beforeAll(async () => {
    const store = await createDocumentStore({
      name: 'document-store-test',
      engine: new SqliteEngine(':memory:'),
    });
    repository = store.repository;
  });

  /**
   * 🔴 The Definition of Done, as one test: **an ADR and a planning document, no special-casing.**
   * A model that fits 26 ADRs and not 136 planning documents fails in F4, three features later.
   */
  it('round-trips a real ADR, with its facets', async () => {
    const path = 'docs/architecture/adr-024-a-generic-document-model-on-typeqlite.md';
    const body = read(path);
    const document: StoredDocument = {
      documentId: namespacedId('adr-024-a-generic-document-model-on-typeqlite'),
      title: titleOf(body),
      kind: 'adr',
      path,
      body,
      facets: [
        { name: 'status', value: 'Proposed' },
        { name: 'date', value: '2026-09-01' },
        { name: 'extends', value: 'adr-018' },
      ],
      tags: ['document-store', 'typedblite'],
    };

    await repository.add(document);
    const found = await repository.get(document.documentId);

    assert.ok(found);
    assert.equal(found.title, 'ADR-024: A Generic Document Model on TypeQLite');
    assert.equal(found.kind, 'adr');
    assert.equal(found.path, path);
    // 🔴 Byte-for-byte. This body is 6 KB of Markdown full of quotes, backslashes and `$`.
    assert.equal(found.body, body);
    assert.equal(found.facets.length, 3);
    // Normalised on the way in: `Proposed` was stored, `proposed` comes back.
    assert.deepEqual(
      found.facets.find((facet) => facet.name === 'status'),
      { name: 'status', value: 'proposed' },
    );
    assert.deepEqual([...found.tags], ['document-store', 'typedblite']);
  });

  /**
   * 🔴 The other half, and the one the model exists for. A phase checklist is the shape **122 of
   * the 225** documents take: no metadata at all, identified by its path.
   */
  it('round-trips a real phase checklist that has no facets and no tags', async () => {
    const path = 'docs/planning/document-store/phases/01-context/checklist.md';
    const body = read(path);
    const document: StoredDocument = {
      documentId: namespacedId('planning/document-store/phases/01-context/checklist'),
      title: titleOf(body),
      kind: 'checklist',
      path,
      body,
      facets: [],
      tags: [],
    };

    await repository.add(document);
    const found = await repository.get(document.documentId);

    assert.ok(found, 'a document with no facets must not read back as absent');
    assert.equal(found.body, body);
    assert.deepEqual([...found.facets], []);
    assert.deepEqual([...found.tags], []);
  });

  /**
   * 🔴 The bug the three-query read path exists to prevent. Folding `has doc-facet $f` into the
   * base match returns **zero rows** for a document with no facets — so the normal case, 158 of
   * 225, would read back as missing rather than as empty.
   */
  it('does not report a facet-less document as absent', async () => {
    const id = namespacedId('planning/no-facets-at-all');
    await repository.add({
      documentId: id,
      title: 'No metadata whatsoever',
      kind: 'summary',
      path: 'docs/planning/x/summary.md',
      body: 'body',
      facets: [],
      tags: [],
    });

    assert.notEqual(await repository.get(id), undefined);
  });

  it('returns undefined for a document that does not exist', async () => {
    assert.equal(await repository.get(namespacedId('never-written')), undefined);
  });

  /**
   * Every document in this corpus is Markdown, and Markdown is adversarial to a string-built query
   * language. `typeQLiteValue` is what stands between the two.
   */
  it('survives a body full of TypeQLite-hostile characters', async () => {
    const body = [
      'match $d isa document, has doc-id "x";',
      'A "quoted" phrase, a backslash \\, a brace { and }, a dollar $var.',
      "An apostrophe's worth of trouble, and a newline follows.",
      '```typeqlite\ninsert $x isa thing, has attr "value";\n```',
    ].join('\n');
    const id = namespacedId('planning/hostile-body');

    await repository.add({
      documentId: id,
      title: 'Hostile',
      kind: 'note',
      path: 'docs/planning/hostile.md',
      body,
      facets: [{ name: 'quote', value: 'a "quoted" value' }],
      tags: [],
    });
    const found = await repository.get(id);

    assert.equal(found?.body, body);
    assert.deepEqual(found?.facets, [{ name: 'quote', value: 'a "quoted" value' }]);
  });

  /**
   * 🔴 The refusal a caller must be able to branch on. This used to reach a transport as a generic
   * `HANDLER_FAILURE` carrying the engine's `[CNT9] Constraint '@unique' has been violated`, so
   * "that id exists" and "the store is broken" were the same code — with the message as their only
   * difference, which is what the shared documentation tells callers never to read.
   */
  it('rejects a duplicate document-id with a code, not just a message', async () => {
    const id = namespacedId('planning/duplicate-coded');
    const document: StoredDocument = {
      documentId: id,
      title: 'First',
      kind: 'note',
      path: 'docs/planning/duplicate-coded.md',
      body: 'first',
      facets: [],
      tags: [],
    };
    await repository.add(document);

    await assert.rejects(
      () => repository.add(document),
      (error: Error & { code?: string; exitCode?: number }) => {
        assert.equal(error.code, 'duplicate-document');
        // The domain knows this was refused rather than broken; `3` is the conflict exit code.
        assert.equal(error.exitCode, 3);
        assert.match(error.message, /already exists/);
        assert.doesNotMatch(error.message, /CNT9/, 'the engine message must not be the contract');
        return true;
      },
    );
  });

  it('rejects a duplicate document-id, because @key is a real constraint', async () => {
    const id = namespacedId('planning/duplicate');
    const document: StoredDocument = {
      documentId: id,
      title: 'First',
      kind: 'note',
      path: 'docs/planning/duplicate.md',
      body: 'first',
      facets: [],
      tags: [],
    };

    await repository.add(document);
    await assert.rejects(() => repository.add({ ...document, title: 'Second' }));
  });

  it('refuses a document whose id was not namespaced', async () => {
    await assert.rejects(
      () =>
        repository.add({
          documentId: 'adr-024',
          title: 'Unnamespaced',
          kind: 'adr',
          path: 'docs/architecture/adr-024.md',
          body: '',
          facets: [],
          tags: [],
        }),
      /not namespaced/,
    );
  });
});
