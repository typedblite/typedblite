import { DOCUMENT_KINDS } from '@typedblite/document-store-domain';

import { REFERENCE_KEYS, type Extraction } from '../src/index.js';

/** What the sweep expects of a corpus. The sweep owns these lists, not the library: a value outside one fails the sweep by name. */
export interface Expected {
  /** The `status` values in use. A new status is a deliberate addition here. */
  readonly statuses: readonly string[];
  /** The front-matter keys in use, besides the closed list of reference keys (which are always expected). */
  readonly keys: readonly string[];
}

/** The vocabulary this repository's `docs/` uses today, from the survey in the Phase 00 summary. */
export const REPOSITORY_EXPECTED: Expected = {
  statuses: ['complete', 'accepted', 'active', 'in-progress', 'proposed'],
  keys: ['kind', 'status', 'phase', 'date', 'decision-owners', 'title', 'branch', 'initiative', 'amended-by'],
};

/** Problem types that mean a file's metadata was not understood: a clean corpus has none. */
const METADATA_PROBLEMS = ['malformed-front-matter', 'unknown-kind', 'invalid-facet-name'];

/**
 * Every way the extractions break the sweep's invariants, each naming its file, so a failure says which document and what.
 * Empty means the corpus is as expected. It does not count anything: counts belong to the frozen corpus.
 */
export function violations(extractions: readonly Extraction[], expected: Expected): string[] {
  const keys = new Set<string>([...expected.keys, ...REFERENCE_KEYS]);
  const statuses = new Set(expected.statuses);
  const out: string[] = [];

  for (const { document, problems } of extractions) {
    if (!(DOCUMENT_KINDS as readonly string[]).includes(document.kind)) out.push(`${document.path}: kind "${document.kind}" is not one of the store's`);
    for (const facet of document.facets) {
      if (facet.name === 'status' && !statuses.has(facet.value)) out.push(`${document.path}: status "${facet.value}" is not in the vocabulary`);
      if (!keys.has(facet.name)) out.push(`${document.path}: front-matter key "${facet.name}" is not one the sweep expects`);
    }
    for (const problem of problems) {
      if (METADATA_PROBLEMS.includes(problem.type)) out.push(`${problem.file}:${problem.line ?? '?'}: ${problem.type}: ${problem.detail}`);
    }
  }
  return [...new Set(out)];
}
