import type { FrontMatterEntry } from './yaml-subset.js';

/**
 * The front-matter keys whose values name other documents (ADR-016 D7). **Closed on purpose:** a key outside it is a facet and
 * nothing more, so adding a way for documents to point at each other is a deliberate edit to this list, with a spec, and not a
 * side effect of an author inventing a key. The key is the edge's label.
 */
export const REFERENCE_KEYS = [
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
] as const;

export type ReferenceKey = (typeof REFERENCE_KEYS)[number];

export const isReferenceKey = (key: string): key is ReferenceKey => (REFERENCE_KEYS as readonly string[]).includes(key);

/** One value under a reference key, not yet resolved to a document. */
export interface Reference {
  readonly key: ReferenceKey;
  /** The value as written, trimmed: `adr-008`, `doc-ingest`. */
  readonly token: string;
  /** The 1-based line of the key. */
  readonly line: number;
}

/**
 * The references a document makes: one per value under a key in the closed list, in the order written. A reference key's values
 * are also facets (the raw token), because `facetsOf` makes a facet of every key; this adds the edges.
 */
export function referencesOf(entries: readonly FrontMatterEntry[]): Reference[] {
  const references: Reference[] = [];
  for (const entry of entries) {
    if (!isReferenceKey(entry.key)) continue;
    for (const value of entry.values) {
      const token = value.trim();
      if (token !== '') references.push({ key: entry.key, token, line: entry.line });
    }
  }
  return references;
}
