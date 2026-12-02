/**
 * Search over DocumentStore — **on a real, mixed slice of this repository**.
 *
 * 🔴 Full text, facets and tags are asserted **separately**, because they fail differently: full
 * text goes through FTS5 and facets through exact TypeQLite match (ADR-024 D7/D8). A suite that only
 * checked "some rows came back" would pass with either half broken.
 */
import { describe, it, beforeAll } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SqliteEngine } from '@typedblite/runtime';
import { createDocumentStore } from '../src/lib/typedblite-document.repository.js';
import type { TypeDBLiteDocumentRepository } from '../src/lib/typedblite-document.repository.js';
import {
  DEFAULT_SEARCH_LIMIT,
  isTruncated,
  namespacedId,
  type DocumentKind,
  type StoredDocument,
} from '@typedblite/document-store-domain';

// A snapshot of real documents from lean-agile-os (dev, Dec 1 2026), kept at their original paths so
// each fixture's `path` below still names where it came from.
const REPO_ROOT = join(import.meta.dirname, 'fixtures', 'corpus');
const read = (relative: string) => readFileSync(join(REPO_ROOT, relative), 'utf8');
const titleOf = (markdown: string) =>
  markdown.split('\n').find((line) => line.startsWith('# '))?.slice(2).trim() ?? '';

/** A real slice: two ADRs, a standard, a checklist, a summary. Different shapes on purpose. */
const CORPUS: ReadonlyArray<{
  readonly localId: string;
  readonly path: string;
  readonly kind: DocumentKind;
  readonly facets: ReadonlyArray<{ name: string; value: string }>;
  readonly tags: readonly string[];
}> = [
  {
    localId: 'adr-024-a-generic-document-model-on-typeqlite',
    path: 'docs/architecture/adr-024-a-generic-document-model-on-typeqlite.md',
    kind: 'adr',
    // 🔴 Stored capitalised on purpose. docs-store's Nouveau index makes capitalised values
    // unqueryable and the filter returns nothing rather than erroring.
    facets: [{ name: 'Status', value: 'Proposed' }],
    tags: ['document-store'],
  },
  {
    localId: 'adr-023-a-scope-for-the-composition-root',
    path: 'docs/architecture/adr-023-a-scope-for-the-composition-root.md',
    kind: 'adr',
    facets: [{ name: 'status', value: 'accepted' }],
    tags: ['composition-root'],
  },
  {
    localId: 'standards/governance/multi-phase-lifecycle-standard',
    path: 'docs/standards/governance/multi-phase-lifecycle-standard.md',
    kind: 'standard',
    facets: [{ name: 'status', value: 'active' }],
    tags: ['governance'],
  },
  {
    localId: 'planning/document-store/phases/02-search/checklist',
    path: 'docs/planning/document-store/phases/02-search/checklist.md',
    kind: 'checklist',
    facets: [],
    tags: [],
  },
  {
    localId: 'planning/document-store/phases/01-context/summary',
    path: 'docs/planning/document-store/phases/01-context/summary.md',
    kind: 'summary',
    facets: [],
    tags: [],
  },
];

const idsOf = (result: { hits: readonly { documentId: string }[] }) =>
  new Set(result.hits.map((hit) => hit.documentId));

describe('DocumentStore search', () => {
  let repository: TypeDBLiteDocumentRepository;

  beforeAll(async () => {
    const store = await createDocumentStore({
      name: 'document-store-search-test',
      engine: new SqliteEngine(':memory:'),
    });
    repository = store.repository;

    for (const entry of CORPUS) {
      const body = read(entry.path);
      const document: StoredDocument = {
        documentId: namespacedId(entry.localId),
        title: titleOf(body),
        kind: entry.kind,
        path: entry.path,
        body,
        facets: [...entry.facets],
        tags: [...entry.tags],
      };
      await repository.add(document);
    }
  });

  describe('full text', () => {
    /**
     * 🔴 **A named document that must be findable, by a word that is not in its title.** A count is
     * not evidence — `singularity`'s store had four under-extraction regressions and its first real
     * use of the read path found it 175 documents short.
     */
    it('finds a document by a word in its body, not its title', async () => {
      const hits = await repository.search({ text: 'nouveau' });

      assert.ok(
        idsOf(hits).has(namespacedId('adr-024-a-generic-document-model-on-typeqlite')),
        'ADR-024 discusses Nouveau in its body and says nothing of it in its title',
      );
    });

    it('carries a BM25 rank on a full-text hit', async () => {
      const [first] = (await repository.search({ text: 'replication' })).hits;

      assert.ok(first);
      assert.equal(typeof first.rank, 'number');
    });

    it('returns no hits, and a total of zero, for a term nothing contains', async () => {
      const result = await repository.search({ text: 'zzzzunfindableterm' });

      assert.deepEqual(result.hits, []);
      // 🔴 Asserted as well as the hits, because "nothing matched" and "nothing was shown you"
      // must not be the same reading. A zero total is what makes the first one sayable.
      assert.equal(result.total, 0);
    });

    it('honours the limit, and says how much it did not return', async () => {
      const result = await repository.search({ text: 'the', limit: 2 });

      assert.ok(result.hits.length <= 2);
      assert.equal(result.limit, 2);
      // 🔴 The assertion this file did not have, and the reason ADR-051 vanished from
      // `status:accepted` the day it was accepted: a caller handed exactly `limit` hits could not
      // tell a complete answer from the first page of a longer one
      // (`d-20260908-mvp-documentation-search-silently-truncates-at`). Asserted as strictly
      // greater, not merely present — a `total` that equalled `hits.length` would satisfy a
      // typeof check while saying nothing.
      assert.ok(
        result.total > result.hits.length,
        `'the' appears in more than two documents, so this search is truncated and must say so (total ${result.total})`,
      );
      assert.equal(isTruncated(result), true);
    });

    it('reports a total equal to the hits when nothing was cut', async () => {
      // The negative control for the assertion above: `isTruncated` must be false for a complete
      // answer, or it would report every search as truncated and mean nothing.
      const result = await repository.search({ text: 'zzzzunfindableterm' });

      assert.equal(isTruncated(result), false);
      assert.equal(result.limit, DEFAULT_SEARCH_LIMIT);
    });
  });

  describe('tags', () => {
    it('finds a document by tag and excludes one without it', async () => {
      const hits = idsOf(await repository.search({ tags: ['governance'] }));

      assert.ok(hits.has(namespacedId('standards/governance/multi-phase-lifecycle-standard')));
      assert.equal(hits.has(namespacedId('adr-023-a-scope-for-the-composition-root')), false);
    });

    it('returns nothing for a tag no document carries', async () => {
      assert.deepEqual((await repository.search({ tags: ['no-such-tag'] })).hits, []);
    });
  });

  describe('facets', () => {
    it('finds a document by an exact name and value', async () => {
      const hits = idsOf(await repository.search({ facets: [{ name: 'status', value: 'active' }] }));

      assert.ok(hits.has(namespacedId('standards/governance/multi-phase-lifecycle-standard')));
    });

    /**
     * 🔴 The assertion that catches a substring match pretending to be an exact one. Three
     * documents carry a `status` facet; only one carries `status:accepted`.
     */
    it('excludes a document with the same facet name and a different value', async () => {
      const hits = idsOf(
        await repository.search({ facets: [{ name: 'status', value: 'accepted' }] }),
      );

      assert.ok(hits.has(namespacedId('adr-023-a-scope-for-the-composition-root')));
      assert.equal(hits.has(namespacedId('standards/governance/multi-phase-lifecycle-standard')), false);
      assert.equal(
        hits.has(namespacedId('adr-024-a-generic-document-model-on-typeqlite')),
        false,
        'ADR-024 is proposed, not accepted',
      );
    });

    /**
     * 🔴 The `docs-store` defect, asserted rather than assumed away. Its status values are stored
     * capitalised and Nouveau cannot query them — the filter returns **nothing at all** rather than
     * erroring, which is indistinguishable from a corpus with no matches.
     */
    it('matches a facet stored capitalised, queried lower-case', async () => {
      const hits = idsOf(
        await repository.search({ facets: [{ name: 'status', value: 'proposed' }] }),
      );

      assert.ok(
        hits.has(namespacedId('adr-024-a-generic-document-model-on-typeqlite')),
        'stored as Status/Proposed; normalisation at ingest is what makes this findable',
      );
    });

    it('matches a facet queried capitalised too, since the query is normalised as well', async () => {
      const hits = idsOf(
        await repository.search({ facets: [{ name: 'Status', value: 'Proposed' }] }),
      );

      assert.ok(hits.has(namespacedId('adr-024-a-generic-document-model-on-typeqlite')));
    });
  });

  describe('kind', () => {
    it('narrows a result set that full text alone over-returns', async () => {
      // 🔴 Compared on `total`, not on `hits.length`. Both sides are capped at the same default,
      // so a page-sized comparison could only ever say 50 < 50 — the narrowing would be invisible
      // exactly when the corpus is large enough for it to matter.
      const everything = await repository.search({ text: 'the' });
      const adrsOnly = await repository.search({ text: 'the', kind: 'adr' });

      assert.ok(adrsOnly.total > 0);
      assert.ok(adrsOnly.total < everything.total);
      assert.ok(adrsOnly.hits.every((hit) => hit.kind === 'adr'));
    });

    it('finds documents with no facets and no tags at all', async () => {
      const hits = idsOf(await repository.search({ kind: 'checklist' }));

      assert.ok(hits.has(namespacedId('planning/document-store/phases/02-search/checklist')));
    });
  });

  describe('combining the two paths', () => {
    it('intersects full text with a facet, and the intersection is smaller than either side', async () => {
      const byText = await repository.search({ text: 'scope' });
      const byFacet = await repository.search({ facets: [{ name: 'status', value: 'accepted' }] });
      const both = await repository.search({
        text: 'scope',
        facets: [{ name: 'status', value: 'accepted' }],
      });

      assert.ok(both.total > 0);
      assert.ok(both.total < byText.total);
      assert.ok(both.total <= byFacet.total);
      assert.ok(idsOf(both).has(namespacedId('adr-023-a-scope-for-the-composition-root')));
    });

    it('keeps the BM25 rank when a structural filter narrows a text search', async () => {
      const [first] = (await repository.search({ text: 'composition', kind: 'adr' })).hits;

      assert.ok(first);
      assert.equal(typeof first.rank, 'number');
    });

    // A structural-only match has no BM25 score, and fabricating a zero would make an unranked
    // result sort as the best one.
    it('leaves rank undefined when no full text was involved', async () => {
      const [first] = (await repository.search({ kind: 'summary' })).hits;

      assert.ok(first);
      assert.equal(first.rank, undefined);
    });
  });

  describe('criteria that are not a search', () => {
    it('refuses empty criteria rather than returning the whole corpus', async () => {
      await assert.rejects(() => repository.search({}), /at least one of/);
    });

    it('refuses a non-positive limit', async () => {
      await assert.rejects(
        () => repository.search({ kind: 'adr', limit: 0 }),
        /must be positive/,
      );
    });
  });

  /**
   * Limits carried forward from ADR-020 rather than rediscovered later. These tests exist to record
   * what actually happens, not to assert that it is desirable.
   */
  describe('known limits', () => {
    it('cannot answer an exact-cardinality question about tags', async () => {
      // `tags` is one FTS5 column holding several values, so both tags match the one column and
      // there is no way to ask "documents with exactly two tags".
      const hits = (await repository.search({ tags: ['document-store'] })).hits;

      assert.ok(hits.length > 0);
    });

    it("treats Lucene's fuzzy syntax as a caller error, not an empty result", async () => {
      // 🔴 FTS5 has no `~`. A caller error is the better of the two failures — a silent zero-row
      // answer is indistinguishable from a real "no matches" — and this pins it.
      //
      // ⚠️ **The mechanism changed on 2026-09-07 and the behaviour did not.** This used to hold by
      // accident: the text reached FTS5 unquoted, and FTS5 could not parse `~`. Quoting each term
      // for `d-20260907-mvp-documentation-search-errors-on-any-2` removed that parse, so the refusal
      // moved to `assertNoLuceneSyntax` in the domain and is now deliberate. The assertion below is
      // unchanged and was green before and after — which is the point of leaving it exactly as it
      // was rather than rewriting it to match the new internals.
      await assert.rejects(() => repository.search({ text: 'replication~2' }));
    });

    it('refuses a term boost too, and says which operator it refused', async () => {
      // 🔴 The pair, because enumerating one operator and not the other is how a list becomes stale.
      await assert.rejects(
        () => repository.search({ text: 'replication^3' }),
        /boost/,
      );
    });
  });

  /**
   * 🔴 **A hyphen is a character in a search term, not FTS5 syntax** —
   * `d-20260907-mvp-documentation-search-errors-on-any-2`.
   *
   * The text clause interpolated the caller's string raw while the tags clause one line below it
   * called `quoted()`, and that clause's own comment already described this failure: *"FTS5 reads a
   * bare hyphen as syntax, not as a character. `no-such-tag` parses as a column reference and fails
   * with `no such column: such`."* The fix was known, written down, and applied to one of two
   * adjacent branches.
   *
   * ⚠️ **Distinct from the fuzzy-syntax case above, and that distinction is the point.** `~` is a
   * caller writing Lucene at an engine that has none, and erroring is right. A hyphen is an ordinary
   * character in ordinary prose — this corpus is full of `load-bearing`, `read-only`, `test-first` —
   * and erroring on it is not a caller mistake being reported.
   */
  describe('hyphenated terms', () => {
    it('searches a hyphenated term literally rather than erroring', async () => {
      const hits = (await repository.search({ text: 'document-store' })).hits;

      // Asserted on content, not on shape: the corpus slice below contains this exact hyphenated
      // string, so an empty result would mean the term was quoted into something unmatchable.
      assert.ok(hits.length > 0, 'a hyphenated term present in the corpus found nothing');
    });

    it('returns an empty result for an absent hyphenated term, rather than an error', async () => {
      const hits = (await repository.search({ text: 'zzzz-unfindable-term' })).hits;

      assert.equal(hits.length, 0);
    });

    it('still intersects a hyphenated term with a structural filter', async () => {
      // 🔴 The two halves are built separately and intersected, so quoting the text clause must not
      // change which ids the structural half narrows.
      const hits = (await repository.search({ text: 'document-store', kind: 'adr' })).hits;

      assert.ok(hits.every((hit) => hit.kind === 'adr'));
    });
  });
});
