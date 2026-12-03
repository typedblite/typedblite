import { canonical, computeRevision } from '@typedblite/content-revision';
import { describe, expect, it } from 'vitest';

import { namespacedId, type StoredDocument } from './document.js';
import { documentRevision, documentState } from './revision.js';

const document: StoredDocument = {
  documentId: namespacedId('adr-001'),
  title: 'First',
  kind: 'adr',
  path: 'docs/adr-001.md',
  body: '# First\n',
  facets: [
    { name: 'status', value: 'accepted' },
    { name: 'owner', value: 'founder' },
  ],
  tags: ['storage', 'sync'],
};
const withChange = (change: Partial<StoredDocument>): StoredDocument => ({ ...document, ...change });

describe('the state a revision covers', () => {
  it('is title, kind, path, body, one attribute per facet and one per tag, and no roles', () => {
    expect(documentState(document)).toEqual({
      type: 'document',
      attributes: [
        { type: 'doc-title', value: 'First' },
        { type: 'doc-kind', value: 'adr' },
        { type: 'doc-path', value: 'docs/adr-001.md' },
        { type: 'doc-body', value: '# First\n' },
        { type: 'doc-facet', value: 'status:accepted' },
        { type: 'doc-facet', value: 'owner:founder' },
        { type: 'doc-tag', value: 'storage' },
        { type: 'doc-tag', value: 'sync' },
      ],
      roles: [],
    });
  });

  it('holds neither the id nor the revision', () => {
    const types = documentState({ ...document, revision: '9-abc' } as StoredDocument).attributes.map((attribute) => attribute.type);
    expect(types).not.toContain('doc-id');
    expect(types).not.toContain('doc-revision');
  });

  it('is taken over the normalised document: a facet or tag in any case is the same content', () => {
    const shouting = withChange({ facets: [{ name: 'Status', value: 'ACCEPTED' }, { name: 'owner', value: ' founder ' }], tags: [' Storage', 'SYNC'] });
    expect(documentState(shouting)).toEqual(documentState(document));
  });
});

describe('the revision of a document', () => {
  it('is the library’s own computeRevision over that state, nothing more', () => {
    expect(documentRevision(document)).toBe(computeRevision({ state: documentState(document) }));
    expect(documentRevision(document, '3-abc')).toBe(computeRevision({ state: documentState(document), parent: '3-abc' }));
  });

  it('does not change when only the id changes', () => {
    expect(documentRevision(withChange({ documentId: namespacedId('another-id') }))).toBe(documentRevision(document));
  });

  it('does not change when only a revision is carried on the input', () => {
    expect(documentRevision({ ...document, revision: '7-ffff' } as StoredDocument)).toBe(documentRevision(document));
  });

  it('does not change when facets or tags are reordered', () => {
    expect(documentRevision(withChange({ facets: [...document.facets].reverse(), tags: [...document.tags].reverse() }))).toBe(documentRevision(document));
  });

  it('gives the same revision for the same content on the same parent, however often and wherever it is asked', () => {
    const copy: StoredDocument = JSON.parse(JSON.stringify(document));
    expect(documentRevision(copy, '2-aa')).toBe(documentRevision(document, '2-aa'));
  });

  it.each([
    ['the title', { title: 'Second' }],
    ['the kind', { kind: 'note' as const }],
    ['the path', { path: 'docs/elsewhere.md' }],
    ['the body', { body: '# First\n\nMore.\n' }],
    ['a facet value', { facets: [{ name: 'status', value: 'proposed' }, { name: 'owner', value: 'founder' }] }],
    ['a facet removed', { facets: [{ name: 'status', value: 'accepted' }] }],
    ['a tag changed', { tags: ['storage', 'replication'] }],
    ['a tag removed', { tags: ['storage'] }],
  ])('changes when %s changes', (_name, change) => {
    expect(documentRevision(withChange(change))).not.toBe(documentRevision(document));
  });

  it('is the canonical encoding that is hashed, so a value cannot forge a second field', () => {
    const forged = withChange({ title: 'x', body: 'y' });
    const shifted = withChange({ title: 'xy', body: '' });
    expect(canonical(documentState(forged))).not.toBe(canonical(documentState(shifted)));
    expect(documentRevision(forged)).not.toBe(documentRevision(shifted));
  });
});

describe('the format and the generation', () => {
  const generation = (revision: string) => Number(revision.slice(0, revision.indexOf('-')));

  it('is generation-digest: a new document is generation 1, with a 32-character hex digest', () => {
    expect(documentRevision(document)).toMatch(/^1-[0-9a-f]{32}$/);
  });

  it('is the parent’s generation plus one for an update, however far along the parent is', () => {
    expect(generation(documentRevision(document, '1-aaaa'))).toBe(2);
    expect(generation(documentRevision(document, '41-bbbb'))).toBe(42);
  });

  it('gives a different digest for the same content on a different parent', () => {
    const a = documentRevision(document, '1-aaaa');
    const b = documentRevision(document, '1-bbbb');
    expect(generation(a)).toBe(generation(b));
    expect(a).not.toBe(b);
  });

  it('chains: each write takes the previous revision as its parent', () => {
    const first = documentRevision(document);
    const second = documentRevision(withChange({ body: 'two' }), first);
    const third = documentRevision(withChange({ body: 'three' }), second);
    expect([first, second, third].map(generation)).toEqual([1, 2, 3]);
    expect(new Set([first, second, third]).size).toBe(3);
  });

  it('treats a document with no revision, stored before revisions existed, as having no parent: its next write is 1-…', () => {
    const legacy: string | undefined = undefined;
    expect(documentRevision(document, legacy)).toBe(documentRevision(document));
    expect(documentRevision(document, legacy)).toMatch(/^1-/);
  });

  it('refuses a parent that is not a revision, rather than counting from nonsense', () => {
    expect(() => documentRevision(document, 'not-a-revision')).toThrow(/Malformed revision/);
    expect(() => documentRevision(document, '0-abc')).toThrow(/Malformed revision/);
  });
});
