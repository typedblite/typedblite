/**
 * `update` and `list` against a real store (ADR-016 D8, D12).
 */
import { describe, it, beforeEach } from 'vitest';
import assert from 'node:assert/strict';
import { SqliteEngine } from '@typedblite/runtime';
import {
  DocumentNotFoundError,
  documentRevision,
  namespacedId,
  type StoredDocument,
} from '@typedblite/document-store-domain';
import { createDocumentStore } from '../src/lib/typedblite-document.repository.js';
import { TypeDBLiteDocumentRepository } from '../src/lib/typedblite-document.repository.js';

const doc = (local: string, change: Partial<StoredDocument> = {}): StoredDocument => ({
  documentId: namespacedId(local),
  title: `Title of ${local}`,
  kind: 'note',
  path: `docs/${local}.md`,
  body: `body of ${local}`,
  facets: [],
  tags: [],
  ...change,
});

/** An `update` whose insert is invalid TypeQL, so it fails after the delete has run. */
class BreakingRepository extends TypeDBLiteDocumentRepository {
  protected override insertQuery(clean: StoredDocument, revision: string): string {
    return clean.body.includes('BREAK') ? 'insert this is not typeql;' : super.insertQuery(clean, revision);
  }
}

/** What `update` would be with no transaction: delete, then insert, as two statements. */
class NaiveRepository extends BreakingRepository {
  public override async update(document: StoredDocument) {
    await this.remove(document.documentId);
    await this.database_().execute(this.insertQuery(document, documentRevision(document)));
    return { changed: true };
  }
  private database_() {
    return (this as unknown as { database: { execute(q: string): Promise<unknown> } }).database;
  }
}

async function open() {
  const store = await createDocumentStore({ name: 'update-list', engine: new SqliteEngine(':memory:') });
  const repository = new BreakingRepository(store.database, store.engine);
  return { ...store, repository };
}

describe('document update', () => {
  let ctx: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => {
    ctx = await open();
  });

  it('replaces title, kind, path, body, facets and tags, and stores the next revision', async () => {
    const before = doc('a', { facets: [{ name: 'status', value: 'draft' }], tags: ['one'] });
    await ctx.repository.add(before);
    const first = (await ctx.repository.get(before.documentId))?.revision;

    const after = doc('a', {
      title: 'New',
      kind: 'adr',
      path: 'docs/new.md',
      body: 'new body',
      facets: [{ name: 'status', value: 'accepted' }],
      tags: ['two'],
    });
    const outcome = await ctx.repository.update(after);

    const read = await ctx.repository.get(after.documentId);
    assert.equal(outcome.changed, true);
    assert.equal(outcome.revision, read?.revision);
    assert.equal(read?.revision, documentRevision(after, first));
    assert.match(read?.revision ?? '', /^2-/);
    assert.deepEqual({ ...read, revision: undefined }, { ...after, revision: undefined });
  });

  it('chains: a third content is generation 3', async () => {
    await ctx.repository.add(doc('a'));
    await ctx.repository.update(doc('a', { body: 'two' }));
    const third = await ctx.repository.update(doc('a', { body: 'three' }));
    assert.match(third.revision ?? '', /^3-/);
  });

  it('writes nothing for identical content, and answers the revision it already has', async () => {
    await ctx.repository.add(doc('a'));
    const before = (await ctx.repository.get(doc('a').documentId))?.revision;
    const outcome = await ctx.repository.update(doc('a'));
    assert.deepEqual(outcome, { changed: false, revision: before });
    assert.equal((await ctx.repository.get(doc('a').documentId))?.revision, before);
  });

  it('refuses an id nothing holds, rather than adding it', async () => {
    await assert.rejects(ctx.repository.update(doc('absent')), (error: unknown) => {
      assert.ok(error instanceof DocumentNotFoundError);
      assert.equal(error.code, 'document-not-found');
      return true;
    });
    assert.equal(await ctx.repository.get(doc('absent').documentId), undefined);
  });

  it('refuses a supplied revision, as add does', async () => {
    await ctx.repository.add(doc('a'));
    await assert.rejects(
      ctx.repository.update({ ...doc('a', { body: 'x' }), revision: '9-abc' } as StoredDocument),
      /cannot be supplied/,
    );
  });

  // 🔴 Never partly: the insert fails after the delete has run, and the document is still there with its old content.
  it('leaves the old content when the write fails part-way', async () => {
    await ctx.repository.add(doc('a', { facets: [{ name: 'status', value: 'draft' }] }));
    const before = await ctx.repository.get(doc('a').documentId);

    await assert.rejects(ctx.repository.update(doc('a', { body: 'BREAK' })));

    assert.deepEqual(await ctx.repository.get(doc('a').documentId), before);
  });

  // 🔴 Checked to fail: the same break, with delete and insert as two statements, loses the document. The real update's spec
  // above would be satisfied by a repository that never lost anything only because of the transaction.
  it('would lose the document if the update were delete then insert with no transaction', async () => {
    const naive = new NaiveRepository(ctx.database, ctx.engine);
    await naive.add(doc('a'));
    await assert.rejects(naive.update(doc('a', { body: 'BREAK' })));
    assert.equal(await naive.get(doc('a').documentId), undefined, 'the naive update left the document missing');
  });

  describe('a document stored before revisions existed', () => {
    const old = (local: string) =>
      `insert $d isa document, has doc-id "${namespacedId(local)}", has doc-title "Old", has doc-kind "note",
        has doc-path "docs/${local}.md", has doc-body "old body";`;

    it('is left alone when unchanged, and still has no revision', async () => {
      await ctx.database.execute(old('o'));
      const outcome = await ctx.repository.update({
        documentId: namespacedId('o'), title: 'Old', kind: 'note', path: 'docs/o.md', body: 'old body', facets: [], tags: [],
      });
      assert.deepEqual(outcome, { changed: false });
      assert.equal((await ctx.repository.get(namespacedId('o')))?.revision, undefined);
    });

    it('gets 1-… on its next changed write', async () => {
      await ctx.database.execute(old('o'));
      const outcome = await ctx.repository.update({
        documentId: namespacedId('o'), title: 'Old', kind: 'note', path: 'docs/o.md', body: 'changed', facets: [], tags: [],
      });
      assert.match(outcome.revision ?? '', /^1-/);
    });
  });
});

describe('document list', () => {
  let ctx: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => {
    ctx = await open();
    for (const [local, change] of [
      ['c', { kind: 'adr' as const, path: 'docs/architecture/c.md', facets: [{ name: 'status', value: 'accepted' }] }],
      ['a', { path: 'docs/planning/a.md' }],
      ['b', { path: 'docs/planning/b.md' }],
      ['d', { path: 'notes/d.md' }],
    ] as const) await ctx.repository.add(doc(local, change));
  });

  it('is empty, with a total of zero, on an empty store', async () => {
    const fresh = await open();
    assert.deepEqual(await fresh.repository.list({}), { documents: [], total: 0, limit: 100, offset: 0 });
  });

  it('lists every document in id order, with no body, carrying id, title, kind, path, revision and facets', async () => {
    const result = await ctx.repository.list({});
    assert.deepEqual(result.documents.map((d) => d.documentId), ['default:a', 'default:b', 'default:c', 'default:d']);
    assert.equal(result.total, 4);
    const c = result.documents[2]!;
    assert.equal('body' in c, false);
    assert.deepEqual(
      { ...c, revision: undefined },
      { documentId: 'default:c', title: 'Title of c', kind: 'adr', path: 'docs/architecture/c.md', facets: [{ name: 'status', value: 'accepted' }], revision: undefined },
    );
    assert.match(c.revision ?? '', /^1-/);
  });

  it('pages by limit and offset, and total is the whole match', async () => {
    const page = await ctx.repository.list({ limit: 2, offset: 1 });
    assert.deepEqual(page.documents.map((d) => d.documentId), ['default:b', 'default:c']);
    assert.deepEqual({ total: page.total, limit: page.limit, offset: page.offset }, { total: 4, limit: 2, offset: 1 });
    const past = await ctx.repository.list({ offset: 10 });
    assert.deepEqual({ n: past.documents.length, total: past.total }, { n: 0, total: 4 });
  });

  it('filters by kind and by path prefix, composing', async () => {
    assert.deepEqual((await ctx.repository.list({ kind: 'adr' })).documents.map((d) => d.documentId), ['default:c']);
    const planning = await ctx.repository.list({ pathPrefix: 'docs/planning/' });
    assert.deepEqual(planning.documents.map((d) => d.documentId), ['default:a', 'default:b']);
    assert.equal(planning.total, 2);
    assert.equal((await ctx.repository.list({ kind: 'adr', pathPrefix: 'docs/planning/' })).total, 0);
  });

  it('refuses a limit or offset that is not a whole number in range', async () => {
    await assert.rejects(ctx.repository.list({ limit: 0 }), /limit/);
    await assert.rejects(ctx.repository.list({ limit: 1.5 }), /limit/);
    await assert.rejects(ctx.repository.list({ offset: -1 }), /offset/);
  });

  it('reads a document stored before revisions as having none, not as absent', async () => {
    await ctx.database.execute(
      `insert $d isa document, has doc-id "default:old", has doc-title "Old", has doc-kind "note", has doc-path "docs/old.md", has doc-body "x";`,
    );
    const old = (await ctx.repository.list({})).documents.find((d) => d.documentId === 'default:old');
    assert.ok(old);
    assert.equal('revision' in old, false);
  });

  it('leaves search refusing empty criteria', async () => {
    await assert.rejects(ctx.repository.search({}), /at least one of/);
  });
});
