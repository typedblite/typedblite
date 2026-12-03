import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { markdownFiles, sweep } from '../../test/corpus.js';
import { REPOSITORY_EXPECTED, violations } from '../../test/invariants.js';

const repository = join(__dirname, '../../../../..');

/**
 * The live sweep: this repository's own `docs/`, asserting invariants and **no counts**, because the corpus grows every week.
 * A document that is added with a status the vocabulary does not know, a kind that is not the store's or front matter the
 * subset cannot read fails here by name. Fix the document, or (for a new status or key) add it to the sweep's own list on purpose.
 */
describe('the repository docs/', () => {
  const files = markdownFiles(repository, 'docs');
  const swept = sweep(repository, 'typedblite', undefined, 'docs');

  it('has Markdown to read', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it('extracts every file, and none throws', () => {
    expect(swept.extractions).toHaveLength(files.length);
    expect(swept.extractions.map((extraction) => extraction.document.path)).toEqual(files);
  });

  it('has no malformed front matter, no unknown kind, and only the statuses, kinds and keys it expects', () => {
    expect(violations(swept.extractions, REPOSITORY_EXPECTED)).toEqual([]);
  });

  it('gives every document its own id', () => {
    expect(new Set(swept.extractions.map((extraction) => extraction.document.documentId)).size).toBe(files.length);
  });
});
