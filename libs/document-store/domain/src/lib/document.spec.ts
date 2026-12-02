import { describe, expect, it } from 'vitest';
import {
  assertDocumentIsWellFormed,
  DocumentStoreError,
  facetFromAttribute,
  facetToAttribute,
  ID_NAMESPACE,
  namespacedId,
  normaliseFacet,
  normaliseTag,
  normalised,
  type StoredDocument,
  assertCriteriaAreUsable,
  assertNoLuceneSyntax,
  DuplicateDocumentError,
  DocumentAddedEvent,
} from './document.js';

const checklist: StoredDocument = {
  documentId: namespacedId('planning/document-store/phases/01-context/checklist'),
  title: 'Phase 01 — The context — Checklist',
  kind: 'checklist',
  path: 'docs/planning/document-store/phases/01-context/checklist.md',
  body: '# Phase 01\n',
  facets: [],
  tags: [],
};

describe('namespacedId', () => {
  it('prefixes a local id with the repository namespace', () => {
    expect(namespacedId('adr-024-a-generic-document-model-on-typeqlite')).toBe(
      `${ID_NAMESPACE}:adr-024-a-generic-document-model-on-typeqlite`,
    );
  });

  // 🔴 Re-namespacing must not produce `lean-agile-os:lean-agile-os:…`. That would be a second
  // identity for the same document, and it would replicate as one.
  it('is idempotent', () => {
    const once = namespacedId('adr-024');
    expect(namespacedId(once)).toBe(once);
  });

  it('refuses a blank local id', () => {
    expect(() => namespacedId('   ')).toThrow(DocumentStoreError);
  });

  // d-20260912-document-ids-carry-the-constant-namespace: the namespace is the PROJECT the marker
  // names, not a constant — `portfolio`'s corpus ingested as `lean-agile-os:planning/…`, which is
  // a second repository's identity on a document that could later replicate into a shared store.
  it('takes the project as the namespace, idempotently for that project and never the constant', () => {
    expect(namespacedId('planning/career-coach', 'portfolio')).toBe('portfolio:planning/career-coach');
    expect(namespacedId('portfolio:planning/career-coach', 'portfolio')).toBe('portfolio:planning/career-coach');
    expect(namespacedId('adr-024', 'lean-agile-os')).toBe(`${ID_NAMESPACE}:adr-024`);
    expect(() => namespacedId('adr-024', '  ')).toThrow(DocumentStoreError);
    expect(() => namespacedId('adr-024', 'a:b')).toThrow(DocumentStoreError);
    // And the well-formedness check admits any project's namespace, refusing only the un-namespaced.
    expect(() => assertDocumentIsWellFormed({ ...checklist, documentId: 'portfolio:planning/x' })).not.toThrow();
    expect(() => assertDocumentIsWellFormed({ ...checklist, documentId: 'planning/x' })).toThrow(/not namespaced/);
  });
});

describe('facet normalisation', () => {
  // 🔴 docs-store stores ADR status as `Accepted`, and Nouveau makes capitalised values
  // unqueryable — the filter returns nothing rather than erroring. doc-facet is read here by exact
  // TypeQLite match, and that path is case-sensitive.
  it('lower-cases and trims both name and value', () => {
    expect(normaliseFacet({ name: '  Status ', value: ' Accepted ' })).toEqual({
      name: 'status',
      value: 'accepted',
    });
  });

  it('refuses a facet name containing the separator', () => {
    expect(() => normaliseFacet({ name: 'sta:tus', value: 'x' })).toThrow(
      /separates name from value/,
    );
  });

  it('allows a colon inside a value, because a value is the remainder', () => {
    const attribute = facetToAttribute({ name: 'source', value: 'https://x/y' });
    expect(facetFromAttribute(attribute)).toEqual({
      name: 'source',
      value: 'https://x/y',
    });
  });

  it('refuses a stored facet with no separator', () => {
    expect(() => facetFromAttribute('status')).toThrow(/no ':'/);
  });

  it('allows an empty value — "draft" and "draft:" are different claims', () => {
    expect(normaliseFacet({ name: 'status', value: '' })).toEqual({
      name: 'status',
      value: '',
    });
  });

  it('refuses a blank tag', () => {
    expect(() => normaliseTag('  ')).toThrow(DocumentStoreError);
  });

  it('normalises facets and tags together', () => {
    const result = normalised({
      ...checklist,
      facets: [{ name: 'Status', value: 'Accepted' }],
      tags: ['TypeDBLite'],
    });
    expect(result.facets).toEqual([{ name: 'status', value: 'accepted' }]);
    expect(result.tags).toEqual(['typedblite']);
  });
});

describe('assertDocumentIsWellFormed', () => {
  // The model's whole point: the document 158 of 225 in this corpus look like is valid.
  it('accepts a document with no facets and no tags', () => {
    expect(() => assertDocumentIsWellFormed(checklist)).not.toThrow();
  });

  it('accepts an empty body — a placeholder file is a real state', () => {
    expect(() => assertDocumentIsWellFormed({ ...checklist, body: '' })).not.toThrow();
  });

  // 🔴 An absent body reaching a TypeQLite insert writes the string "undefined" — ADR-015 D13 in slow
  // motion, and unrecoverable once stored.
  it('refuses an absent body', () => {
    expect(() =>
      assertDocumentIsWellFormed({
        ...checklist,
        body: undefined as unknown as string,
      }),
    ).toThrow(/An empty string is valid/);
  });

  it('refuses an id that was not built through namespacedId', () => {
    expect(() =>
      assertDocumentIsWellFormed({ ...checklist, documentId: 'adr-024' }),
    ).toThrow(/not namespaced/);
  });

  it('refuses a kind outside the corpus survey', () => {
    expect(() =>
      assertDocumentIsWellFormed({
        ...checklist,
        kind: 'blog' as StoredDocument['kind'],
      }),
    ).toThrow(/which is not one of/);
  });

  it('refuses a missing path, because path is data', () => {
    expect(() => assertDocumentIsWellFormed({ ...checklist, path: '' })).toThrow(
      /path is data/,
    );
  });

  it('refuses a missing title', () => {
    expect(() => assertDocumentIsWellFormed({ ...checklist, title: ' ' })).toThrow(
      /needs a title/,
    );
  });
});

/**
 * 🔴 **The refusal that stops an empty search returning the corpus.**
 *
 * A search with no criteria is almost always a caller that forgot to pass them, and answering it
 * with every document looks like a working query. `mvp.documentation.search` relies on this: its
 * own suite asserts the `INVALID_INPUT` a transport reports when criteria are missing.
 */
describe('assertCriteriaAreUsable', () => {
  it.each([
    ['text', { text: 'replication identity' }],
    ['kind', { kind: 'adr' as const }],
    ['tags', { tags: ['governance'] }],
    ['facets', { facets: [{ name: 'status', value: 'accepted' }] }],
  ])('accepts criteria asking by %s', (_label, criteria) => {
    expect(() => assertCriteriaAreUsable(criteria)).not.toThrow();
  });

  it('refuses entirely empty criteria', () => {
    expect(() => assertCriteriaAreUsable({})).toThrow(DocumentStoreError);
    expect(() => assertCriteriaAreUsable({})).toThrow(/whole corpus/);
  });

  it('refuses whitespace-only text — it asks for nothing while looking like it asks', () => {
    expect(() => assertCriteriaAreUsable({ text: '   ' })).toThrow(DocumentStoreError);
  });

  it('refuses empty tag and facet lists, which are also asking nothing', () => {
    expect(() => assertCriteriaAreUsable({ tags: [] })).toThrow(DocumentStoreError);
    expect(() => assertCriteriaAreUsable({ facets: [] })).toThrow(DocumentStoreError);
  });

  it('refuses a non-positive limit rather than returning nothing forever', () => {
    expect(() => assertCriteriaAreUsable({ kind: 'adr', limit: 0 })).toThrow(/must be positive/);
    expect(() => assertCriteriaAreUsable({ kind: 'adr', limit: -1 })).toThrow(/must be positive/);
  });

  it('accepts a positive limit, and an absent one', () => {
    expect(() => assertCriteriaAreUsable({ kind: 'adr', limit: 1 })).not.toThrow();
    expect(() => assertCriteriaAreUsable({ kind: 'adr' })).not.toThrow();
  });

  /**
   * 🔴 **The rule that used to be a side effect** —
   * `d-20260907-mvp-documentation-search-errors-on-any-2`.
   *
   * Fuzzy syntax failed because the caller's text reached FTS5 unquoted and FTS5 could not parse
   * `~`. Quoting each term — which is what makes `load-bearing` searchable at all — removes that
   * parse, so the refusal is now checked here by name instead of being inherited from a parser.
   */
  it.each([
    ['fuzzy', 'replication~2', /fuzzy/],
    ['fuzzy with no distance', 'replication~', /fuzzy/],
    ['boost', 'replication^3', /boost/],
  ])('refuses Lucene %s syntax, naming the operator', (_label, text, matcher) => {
    expect(() => assertNoLuceneSyntax(text)).toThrow(DocumentStoreError);
    expect(() => assertNoLuceneSyntax(text)).toThrow(matcher);
  });

  /**
   * ⚠️ **The negative half, and it is the half that matters.** A rule that refuses too much is the
   * failure this replaces, one direction over: hyphens, apostrophes, dots and slashes are ordinary
   * characters in this corpus's prose, and refusing any of them would break search to protect it
   * from two operators nobody typed.
   */
  it.each([
    ['a hyphenated term', 'load-bearing'],
    ['an apostrophe', "the engine's own log"],
    ['a dotted filename', 'vitest.shared.ts'],
    ['a path', 'docs/architecture/adr-040'],
    ['ordinary prose', 'replication and identity'],
  ])('leaves %s alone', (_label, text) => {
    expect(() => assertNoLuceneSyntax(text)).not.toThrow();
  });

  it('is reached through assertCriteriaAreUsable, not only when called directly', () => {
    expect(() => assertCriteriaAreUsable({ text: 'replication~2' })).toThrow(/fuzzy/);
  });
});

describe('DuplicateDocumentError', () => {
  /**
   * 🔴 `add` refuses a duplicate rather than overwriting, because `@key` is a real constraint and
   * silently overwriting would make it a suggestion. Re-ingest is `remove` then `add`.
   */
  it('is refused, not broken — the exit code is what a transport branches on', () => {
    const error = new DuplicateDocumentError('lean-agile-os:adr-001');

    expect(error.code).toBe('duplicate-document');
    expect(error.exitCode).toBe(3);
    expect(error.name).toBe('DuplicateDocumentError');
    expect(error.message).toContain('lean-agile-os:adr-001');
    expect(error).toBeInstanceOf(DocumentStoreError);
  });
});

describe('DocumentAddedEvent', () => {
  it('carries the id, the kind and the diagnostics the engine returned', () => {
    const event = new DocumentAddedEvent('lean-agile-os:adr-001', 'adr', []);

    expect(event.documentId).toBe('lean-agile-os:adr-001');
    expect(event.kind).toBe('adr');
    expect(event.diagnostics).toEqual([]);
  });
});
