import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { markdownFiles, sweep } from '../../test/corpus.js';

const root = join(__dirname, '../../test/fixtures/corpus');

/** `{ a: 2, b: 1 }` from `['a', 'b', 'a']`, keys sorted so the expectation reads the same every time. */
const count = (values: readonly string[]) =>
  Object.fromEntries(
    [...new Set(values)].sort().map((value) => [value, values.filter((candidate) => candidate === value).length]),
  );

/**
 * The frozen corpus: a committed copy of representative documents, one of every kind and each trap, with **exact** counts.
 * A count over the repository's own `docs/` would fail every time a document is added; a count over a frozen corpus fails only
 * when the extraction changes, which is the point. Adding a fixture means changing these numbers deliberately.
 */
describe('the frozen fixture corpus', () => {
  const swept = sweep(root);
  const documents = swept.extractions.map((extraction) => extraction.document);

  it('has the documents it was built from, one of every kind', () => {
    expect(markdownFiles(root)).toHaveLength(21);
    expect(documents).toHaveLength(21);
    expect(count(documents.map((document) => document.kind))).toEqual({
      adr: 5,
      checklist: 1,
      content: 1,
      feature: 1,
      initiative: 1,
      memory: 1,
      note: 7,
      review: 1,
      standard: 1,
      summary: 1,
      vision: 1,
    });
  });

  it('gives every document a distinct id and a forward-slash path', () => {
    expect(new Set(documents.map((document) => document.documentId)).size).toBe(21);
    expect(documents.every((document) => !document.path.includes('\\'))).toBe(true);
  });

  it('finds this many references and links, and resolves this many to edges', () => {
    expect(swept.extractions.reduce((total, extraction) => total + extraction.references.length, 0)).toBe(11);
    expect(swept.extractions.reduce((total, extraction) => total + extraction.links.length, 0)).toBe(9);
    expect(swept.edges).toHaveLength(14);
    expect(count(swept.edges.map((edge) => edge.label))).toEqual({
      amends: 1,
      'applies-to': 1,
      'decided-by': 1,
      feature: 4,
      implements: 1,
      'links-to': 6,
    });
  });

  it('draws each edge once, with the id the ADR gives it', () => {
    expect(new Set(swept.edges.map((edge) => edge.id)).size).toBe(swept.edges.length);
    expect(swept.edges.every((edge) => edge.id === `${edge.from}|${edge.label}|${edge.to}`)).toBe(true);
  });

  it('reports this many problems of each type', () => {
    expect(count(swept.problems.map((problem) => problem.type))).toEqual({
      'ambiguous-reference': 2,
      'malformed-front-matter': 2,
      'unknown-kind': 1,
      'unresolved-link': 2,
      'unresolved-reference': 1,
    });
  });

  it('names the file and line of every problem', () => {
    expect(swept.problems.map((problem) => `${problem.type} ${problem.file}:${problem.line}`).sort()).toEqual([
      'ambiguous-reference docs/guides/ambiguous.md:3',
      'ambiguous-reference docs/planning/grand-plan/doc-ingest.feature.md:5',
      'malformed-front-matter docs/guides/malformed.md:2',
      'malformed-front-matter docs/guides/unclosed.md:1',
      'unknown-kind docs/guides/unknown-kind.md:2',
      'unresolved-link docs/guides/dangling.md:9',
      'unresolved-link docs/planning/grand-plan/phases/01/summary.md:9',
      'unresolved-reference docs/guides/dangling.md:3',
    ]);
  });

  it('reads each trap the way it is meant to be read', () => {
    const byPath = (path: string) => swept.extractions.find((extraction) => extraction.document.path === path)!;
    // A memory named like an ADR is a memory.
    expect(byPath('docs/memories/adr-052-a-memory.md').document.kind).toBe('memory');
    // A status lower down a header-block file is prose, not a claim.
    expect(byPath('docs/architecture/adr-003-header-only.md').document.facets.filter((facet) => facet.name === 'status')).toEqual([
      { name: 'status', value: 'accepted' },
    ]);
    // A link in backticks or a fence is no link.
    expect(byPath('docs/architecture/adr-003-header-only.md').links.map((link) => link.target)).toEqual(['adr-001-first.md']);
    // A malformed block loses its facets and not its document.
    expect(byPath('docs/guides/malformed.md').document.facets).toEqual([]);
    expect(byPath('docs/guides/malformed.md').links).toHaveLength(1);
    // A BOM does not hide the front matter.
    expect(byPath('docs/guides/bom.md').source).toBe('front-matter');
    // The front matter's title wins, and a file with nothing is named by its file.
    expect(byPath('docs/content/news/launch.md').document.title).toBe('Launch day');
    expect(byPath('docs/guides/plain.md').document.title).toBe('plain');
    // An unknown kind falls back to the path.
    expect(byPath('docs/guides/unknown-kind.md').document.kind).toBe('note');
  });

  it('is the same corpus with CRLF line endings, document for document', () => {
    const crlf = sweep(root, 'corpus', (text) => text.replace(/\r\n|\n/g, '\r\n'));
    expect(crlf.extractions).toEqual(swept.extractions);
    expect(crlf.edges).toEqual(swept.edges);
    expect(crlf.problems).toEqual(swept.problems);
  });
});
