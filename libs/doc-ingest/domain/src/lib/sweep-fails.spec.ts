import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { sweep } from '../../test/corpus.js';
import { REPOSITORY_EXPECTED, violations, type Expected } from '../../test/invariants.js';
import { extractDocument, resolveEdges } from './extract.js';

const extract = (markdown: string, path = 'docs/a.md') => extractDocument({ path, markdown, namespace: 'p' });

/** The sweep is only worth having if it goes red for the things it exists to catch, each of them named. */
describe('the sweep fails, by name', () => {
  it('for a status outside the vocabulary', () => {
    expect(violations([extract('---\nstatus: wip\n---\n# A\n')], REPOSITORY_EXPECTED)).toEqual([
      'docs/a.md: status "wip" is not in the vocabulary',
    ]);
  });

  it('passes every status the vocabulary lists', () => {
    for (const status of REPOSITORY_EXPECTED.statuses) {
      expect(violations([extract(`---\nstatus: ${status}\n---\n# A\n`)], REPOSITORY_EXPECTED)).toEqual([]);
    }
  });

  it('for an unknown kind', () => {
    const found = violations([extract('---\nkind: nonsense\n---\n# A\n')], REPOSITORY_EXPECTED);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^docs\/a\.md:2: unknown-kind: kind "nonsense" is not one of/);
  });

  it('for malformed front matter', () => {
    const found = violations([extract('---\nstatus: |\n  x\n---\n')], REPOSITORY_EXPECTED);
    expect(found).toEqual([expect.stringMatching(/^docs\/a\.md:2: malformed-front-matter: /)]);
  });

  it('for a key outside the closed list that the sweep is told to expect, and it draws no edge', () => {
    const typo = extract('---\nrelated-to: [adr-001]\n---\n# A\n');
    expect(violations([typo], REPOSITORY_EXPECTED)).toEqual(['docs/a.md: front-matter key "related-to" is not one the sweep expects']);
    // Told to expect it, the sweep accepts it as a facet. It is still not a reference, so it is still no edge.
    const told: Expected = { ...REPOSITORY_EXPECTED, keys: [...REPOSITORY_EXPECTED.keys, 'related-to'] };
    expect(violations([typo], told)).toEqual([]);
    expect(typo.references).toEqual([]);
    expect(resolveEdges(typo, [{ documentId: 'p:adr-001-x', path: 'docs/adr-001-x.md' }]).edges).toEqual([]);
  });

  it('for a link to a file that was deleted', () => {
    const swept = sweep(join(__dirname, '../../test/fixtures/corpus'), 'corpus');
    const summary = swept.extractions.find((extraction) => extraction.document.path.endsWith('phases/01/summary.md'))!;
    const known = (without?: string) =>
      swept.extractions
        .filter((extraction) => !without || !extraction.document.path.endsWith(without))
        .map(({ document }) => ({ documentId: document.documentId, path: document.path }));

    const linkedToChecklist = (without?: string) =>
      resolveEdges(summary, known(without)).edges.filter((edge) => edge.to.endsWith('phases/01/checklist'));
    expect(linkedToChecklist()).toHaveLength(1); // the edge is there to lose
    expect(linkedToChecklist('phases/01/checklist.md')).toHaveLength(0);
    const afterDelete = resolveEdges(summary, known('phases/01/checklist.md'));
    expect(afterDelete.problems.map((problem) => `${problem.type} ${problem.file}:${problem.line}`)).toContain(
      'unresolved-link docs/planning/grand-plan/phases/01/summary.md:9',
    );
    // gone.md was already missing; checklist.md is now missing too.
    expect(afterDelete.problems.filter((problem) => problem.type === 'unresolved-link')).toHaveLength(2);
  });
});
