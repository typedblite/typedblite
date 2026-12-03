import { describe, expect, it } from 'vitest';

import { extractDocument, resolveEdges } from './extract.js';

const adr = `---
kind: adr
status: accepted
date: 2026-12-02
decision-owners: [Founder, TypeDBLite maintainers]
extends: [adr-008]
---

# ADR-016: The ingest

See [the editor](adr-008-the-editor.md#d1) and \`[not a link](nope.md)\`.
`;

describe('extractDocument', () => {
  const extraction = extractDocument({ path: 'docs/architecture/adr-016-the-ingest.md', markdown: adr, namespace: 'tl' });

  it('gives a document ready for document.add', () => {
    expect(extraction.document).toEqual({
      documentId: 'tl:adr-016-the-ingest',
      title: 'ADR-016: The ingest',
      kind: 'adr',
      path: 'docs/architecture/adr-016-the-ingest.md',
      body: adr,
      facets: [
        { name: 'kind', value: 'adr' },
        { name: 'status', value: 'accepted' },
        { name: 'date', value: '2026-12-02' },
        { name: 'decision-owners', value: 'founder' },
        { name: 'decision-owners', value: 'typedblite maintainers' },
        { name: 'extends', value: 'adr-008' },
      ],
      tags: [],
    });
    expect(extraction.source).toBe('front-matter');
  });

  it('gives the references and links as written, unresolved, with file lines', () => {
    expect(extraction.references).toEqual([{ key: 'extends', token: 'adr-008', line: 6 }]);
    expect(extraction.links).toEqual([{ target: 'adr-008-the-editor.md', text: 'the editor', line: 11 }]);
    expect(extraction.problems).toEqual([]);
  });

  it('is the same on every call, and the same for a CRLF copy', () => {
    const again = extractDocument({ path: 'docs/architecture/adr-016-the-ingest.md', markdown: adr, namespace: 'tl' });
    expect(again).toEqual(extraction);
    expect(extractDocument({ path: 'docs\\architecture\\adr-016-the-ingest.md', markdown: adr.replace(/\n/g, '\r\n'), namespace: 'tl' })).toEqual(extraction);
  });

  it('still extracts a file with malformed front matter, with one problem and no facets', () => {
    const result = extractDocument({ path: 'docs/a.md', markdown: '---\nstatus: |\n---\n\n# Title\n\n[x](b.md)\n' });
    expect(result.document.title).toBe('Title');
    expect(result.document.facets).toEqual([]);
    expect(result.links).toHaveLength(1);
    expect(result.problems).toEqual([expect.objectContaining({ type: 'malformed-front-matter', file: 'docs/a.md', line: 2 })]);
  });

  it('collects the problems of every part, each with the file', () => {
    const result = extractDocument({ path: 'docs/a.md', markdown: '---\nkind: nonsense\nextends: [x]\n---\n' });
    expect(result.problems.map((problem) => problem.type)).toEqual(['unknown-kind']);
    expect(result.problems.every((problem) => problem.file === 'docs/a.md')).toBe(true);
  });

  it('reads no references from a header block, only from front matter', () => {
    const result = extractDocument({ path: 'docs/architecture/adr-002.md', markdown: '# ADR-002\n\n- **Status:** Accepted\n- **Extends:** [ADR-001](adr-001.md)\n' });
    expect(result.source).toBe('header-block');
    expect(result.references).toEqual([]);
  });

  it('throws only for an input it cannot identify', () => {
    expect(() => extractDocument({ path: '', markdown: 'x' })).toThrow();
    expect(() => extractDocument({ path: 'a.md', markdown: 'x', namespace: 'a b' })).toThrow();
    expect(() => extractDocument({ path: 'a:b.md', markdown: 'x' })).toThrow();
    expect(() => extractDocument({ path: 'a.md', markdown: '' })).not.toThrow();
  });
});

describe('resolveEdges', () => {
  const known = [
    { documentId: 'tl:adr-008-the-editor', path: 'docs/architecture/adr-008-the-editor.md' },
    { documentId: 'tl:adr-016-the-ingest', path: 'docs/architecture/adr-016-the-ingest.md' },
  ];
  const extraction = extractDocument({ path: 'docs/architecture/adr-016-the-ingest.md', markdown: adr, namespace: 'tl' });

  it('draws one labelled edge per resolved reference and link, with a deterministic id', () => {
    expect(resolveEdges(extraction, known)).toEqual({
      edges: [
        { id: 'tl:adr-016-the-ingest|extends|tl:adr-008-the-editor', from: 'tl:adr-016-the-ingest', to: 'tl:adr-008-the-editor', label: 'extends' },
        { id: 'tl:adr-016-the-ingest|links-to|tl:adr-008-the-editor', from: 'tl:adr-016-the-ingest', to: 'tl:adr-008-the-editor', label: 'links-to' },
      ],
      problems: [],
    });
  });

  it('draws nothing and reports a problem for what does not resolve', () => {
    const result = resolveEdges(extraction, [known[1]!]);
    expect(result.edges).toEqual([]);
    expect(result.problems.map((problem) => problem.type)).toEqual(['unresolved-reference', 'unresolved-link']);
  });

  it('draws one edge for the same relation twice', () => {
    const twice = extractDocument({ path: 'docs/a.md', markdown: '# A\n\n[x](b.md) and [y](b.md#z)\n', namespace: 'tl' });
    expect(resolveEdges(twice, [{ documentId: 'tl:b', path: 'docs/b.md' }]).edges).toHaveLength(1);
  });
});
