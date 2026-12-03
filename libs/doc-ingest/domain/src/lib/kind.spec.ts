import { DOCUMENT_KINDS } from '@typedblite/document-store-domain';
import { describe, expect, it } from 'vitest';

import { kindFromPath, kindOf } from './kind.js';
import type { FrontMatterEntry } from './yaml-subset.js';

const entry = (key: string, ...values: string[]): FrontMatterEntry => ({ key, values, line: 3 });

describe('the kind a path implies', () => {
  it.each([
    ['docs/memories/merge-strategy.md', 'memory'],
    ['docs/memory/notes.md', 'memory'],
    ['docs/standards/governance/multi-phase.md', 'standard'],
    ['docs/content/news/launch.md', 'content'],
    ['docs/architecture/adr-015-the-stores.md', 'adr'],
    ['VISION.md', 'vision'],
    ['docs/planning/x/x.initiative.md', 'initiative'],
    ['docs/planning/x/x.feature.md', 'feature'],
    ['docs/planning/x/phases/01/checklist.md', 'checklist'],
    ['docs/planning/x/phases/01/summary.md', 'summary'],
    ['docs/guides/getting-started.md', 'note'],
    ['README.md', 'note'],
  ])('%s is %s', (path, kind) => {
    expect(kindFromPath(path)).toBe(kind);
  });

  it('checks every directory before any filename: a memory named adr-052-… is a memory', () => {
    expect(kindFromPath('docs/memories/adr-052-what-we-learned.md')).toBe('memory');
    expect(kindFromPath('docs/standards/checklist.md')).toBe('standard');
    expect(kindFromPath('docs/content/summary.md')).toBe('content');
  });

  it('finds the directory below a project prefix as well', () => {
    expect(kindFromPath('packages/app/docs/memories/a.md')).toBe('memory');
  });

  it('only ever gives one of the store kinds', () => {
    for (const path of ['a.md', 'docs/memories/a.md', 'adr-1.md', 'x.feature.md']) expect(DOCUMENT_KINDS).toContain(kindFromPath(path));
  });
});

describe('the kind of a document', () => {
  it('takes a front-matter kind that is one of the store, ahead of the path', () => {
    expect(kindOf([entry('kind', 'adr')], 'docs/guides/a.md')).toEqual({ kind: 'adr', problems: [] });
    expect(kindOf([entry('kind', ' Standard ')], 'docs/guides/a.md').kind).toBe('standard');
  });

  it('names an unknown kind and falls back to the path', () => {
    const resolved = kindOf([entry('kind', 'nonsense')], 'docs/memories/a.md');
    expect(resolved.kind).toBe('memory');
    expect(resolved.problems).toEqual([
      { type: 'unknown-kind', file: 'docs/memories/a.md', line: 3, detail: expect.stringContaining('"nonsense"') },
    ]);
  });

  it('uses the path when there is no kind, or an empty one, without a problem', () => {
    expect(kindOf([], 'docs/standards/a.md')).toEqual({ kind: 'standard', problems: [] });
    expect(kindOf([entry('kind')], 'x.feature.md')).toEqual({ kind: 'feature', problems: [] });
  });
});
