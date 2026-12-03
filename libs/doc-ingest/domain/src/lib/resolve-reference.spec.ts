import { describe, expect, it } from 'vitest';

import type { Reference } from './references.js';
import { referenceProblem, resolveReference, type KnownDocument } from './resolve-reference.js';

const doc = (documentId: string, path: string): KnownDocument => ({ documentId, path });
const known = [
  doc('p:adr-008-the-editor', 'docs/architecture/adr-008-the-editor.md'),
  doc('p:adr-009-wasm', 'docs/architecture/adr-009-wasm.md'),
  doc('p:planning/doc-ingest/doc-ingest.feature', 'docs/planning/doc-ingest/doc-ingest.feature.md'),
  doc('p:planning/editor/editor.feature', 'docs/planning/editor/editor.feature.md'),
  doc('p:standards/lifecycle', 'docs/standards/lifecycle.md'),
];

describe('resolving a reference token', () => {
  it('resolves to the one document whose local id starts with the token and a hyphen', () => {
    expect(resolveReference('adr-008', known, 'p:other')).toEqual({ status: 'resolved', documentId: 'p:adr-008-the-editor' });
  });

  it('resolves to the one whose local id equals the token', () => {
    expect(resolveReference('standards/lifecycle', known, 'p:other')).toEqual({ status: 'resolved', documentId: 'p:standards/lifecycle' });
  });

  it('resolves by the file name without its kind suffix', () => {
    expect(resolveReference('doc-ingest', known, 'p:other')).toEqual({
      status: 'resolved',
      documentId: 'p:planning/doc-ingest/doc-ingest.feature',
    });
  });

  it('ignores case and surrounding space', () => {
    expect(resolveReference(' ADR-009 ', known, 'p:other').status).toBe('resolved');
  });

  it('does not match on a prefix that is not followed by a hyphen', () => {
    expect(resolveReference('adr-00', known, 'p:other').status).toBe('unresolved');
    expect(resolveReference('adr-0089', [doc('p:adr-0089-x', 'adr-0089-x.md')], 'p:o').status).toBe('resolved');
    expect(resolveReference('adr-008', [doc('p:adr-0089-x', 'adr-0089-x.md')], 'p:o').status).toBe('unresolved');
  });

  it('is unresolved for no match, and for an empty token', () => {
    expect(resolveReference('adr-999', known, 'p:other')).toEqual({ status: 'unresolved' });
    expect(resolveReference('  ', known, 'p:other')).toEqual({ status: 'unresolved' });
  });

  it('is ambiguous, listing the candidates, for two matches', () => {
    const two = [...known, doc('p:adr-008-a-second', 'docs/architecture/adr-008-a-second.md')];
    expect(resolveReference('adr-008', two, 'p:other')).toEqual({
      status: 'ambiguous',
      candidates: ['p:adr-008-the-editor', 'p:adr-008-a-second'],
    });
  });

  it('is self, not a problem, when the only match is the document itself', () => {
    expect(resolveReference('adr-008', known, 'p:adr-008-the-editor')).toEqual({ status: 'self' });
  });
});

describe('the problem a reference is reported as', () => {
  const reference: Reference = { key: 'extends', token: 'adr-1', line: 4 };

  it('names an unresolved token with its file, line, key and token', () => {
    expect(referenceProblem(reference, { status: 'unresolved' }, 'docs/a.md')).toEqual({
      type: 'unresolved-reference',
      file: 'docs/a.md',
      line: 4,
      detail: expect.stringContaining('"adr-1"'),
    });
  });

  it('names an ambiguous token with its candidates', () => {
    const problem = referenceProblem(reference, { status: 'ambiguous', candidates: ['p:a', 'p:b'] }, 'docs/a.md');
    expect(problem?.type).toBe('ambiguous-reference');
    expect(problem?.detail).toContain('p:a, p:b');
  });

  it('reports nothing for a resolved reference or a self-reference', () => {
    expect(referenceProblem(reference, { status: 'resolved', documentId: 'p:x' }, 'docs/a.md')).toBeUndefined();
    expect(referenceProblem(reference, { status: 'self' }, 'docs/a.md')).toBeUndefined();
  });
});
