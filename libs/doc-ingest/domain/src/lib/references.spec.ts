import { describe, expect, it } from 'vitest';

import { facetsOf } from './facets.js';
import { isReferenceKey, REFERENCE_KEYS, referencesOf } from './references.js';
import type { FrontMatterEntry } from './yaml-subset.js';

const entry = (key: string, values: string[], line = 2): FrontMatterEntry => ({ key, values, line });

describe('the closed list of reference keys', () => {
  it('is exactly the thirteen ADR-016 D7 names', () => {
    expect([...REFERENCE_KEYS]).toEqual([
      'extends',
      'amends',
      'supersedes',
      'superseded-by',
      'implements',
      'depends-on',
      'decided-by',
      'operationalises',
      'operationalised-by',
      'constrained-by',
      'applies-to',
      'feature',
      'features',
    ]);
  });

  it('does not include a key outside it', () => {
    expect(isReferenceKey('extends')).toBe(true);
    expect(isReferenceKey('related-to')).toBe(false);
    expect(isReferenceKey('status')).toBe(false);
  });
});

describe('the references a document makes', () => {
  it('is one per value under a reference key, with the key as the label', () => {
    expect(referencesOf([entry('extends', ['adr-008']), entry('features', ['doc-ingest', ' editor '], 5)])).toEqual([
      { key: 'extends', token: 'adr-008', line: 2 },
      { key: 'features', token: 'doc-ingest', line: 5 },
      { key: 'features', token: 'editor', line: 5 },
    ]);
  });

  it('draws nothing from a key outside the list, or from an empty value', () => {
    expect(referencesOf([entry('status', ['accepted']), entry('related-to', ['adr-001']), entry('extends', ['', '  ', 'adr-2'])])).toEqual([
      { key: 'extends', token: 'adr-2', line: 2 },
    ]);
  });

  it('keeps the values as facets as well, as the raw token', () => {
    const entries = [entry('extends', ['ADR-008'])];
    expect(facetsOf(entries, 'docs/a.md').facets).toEqual([{ name: 'extends', value: 'adr-008' }]);
    expect(referencesOf(entries)[0]?.token).toBe('ADR-008');
  });
});
