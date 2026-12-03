import { describe, expect, it } from 'vitest';

import type { Link } from './links.js';
import { linkProblem, resolveLink, targetPath } from './resolve-link.js';
import type { KnownDocument } from './resolve-reference.js';

const known: KnownDocument[] = [
  { documentId: 'p:architecture/adr-001-a', path: 'docs/architecture/adr-001-a.md' },
  { documentId: 'p:planning/x/x.feature', path: 'docs/planning/x/x.feature.md' },
  { documentId: 'p:README', path: 'README.md' },
];
const link = (target: string, line = 3): Link => ({ target, text: 't', line });

describe('the path a target names', () => {
  it('is normalised against the directory of the file it is written in', () => {
    expect(targetPath('docs/planning/x/phases/01/checklist.md', '../../x.feature.md')).toBe('docs/planning/x/x.feature.md');
    expect(targetPath('docs/a.md', './b.md')).toBe('docs/b.md');
    expect(targetPath('README.md', 'docs/a.md')).toBe('docs/a.md');
    expect(targetPath('docs/a.md', 'sub//c.md')).toBe('docs/sub/c.md');
  });

  it('is undefined when it climbs out of the project root', () => {
    expect(targetPath('docs/a.md', '../../outside.md')).toBeUndefined();
    expect(targetPath('a.md', '../b.md')).toBeUndefined();
  });

  it('reads a Windows separator as a slash', () => {
    expect(targetPath('docs/a.md', '..\\README.md')).toBe('README.md');
  });
});

describe('resolving a link', () => {
  it('resolves to the document at the path the target names', () => {
    expect(resolveLink(link('../architecture/adr-001-a.md'), 'docs/planning/p.md', known, 'p:other')).toEqual({
      status: 'resolved',
      documentId: 'p:architecture/adr-001-a',
    });
  });

  it('reads a leading slash from the project root', () => {
    expect(resolveLink(link('/README.md'), 'docs/a/b.md', known, 'p:other').status).toBe('resolved');
  });

  it('is unresolved, naming the path, when no known document has it', () => {
    expect(resolveLink(link('gone.md'), 'docs/a.md', known, 'p:other')).toEqual({
      status: 'unresolved',
      path: 'docs/gone.md',
      reason: 'no-such-document',
    });
  });

  it('is unresolved when the target leaves the project root', () => {
    expect(resolveLink(link('../../../x.md'), 'docs/a.md', known, 'p:other')).toEqual({
      status: 'unresolved',
      path: undefined,
      reason: 'outside-project',
    });
  });

  it('is self for a link to the file it is in, which is not a problem', () => {
    const resolution = resolveLink(link('./README.md'), 'README.md', known, 'p:README');
    expect(resolution).toEqual({ status: 'self' });
    expect(linkProblem(link('./README.md'), resolution, 'README.md')).toBeUndefined();
  });
});

describe('the problem an unresolved link is reported as', () => {
  it('names the file, the line and the reason', () => {
    const missing = resolveLink(link('gone.md', 9), 'docs/a.md', known, 'p:other');
    expect(linkProblem(link('gone.md', 9), missing, 'docs/a.md')).toEqual({
      type: 'unresolved-link',
      file: 'docs/a.md',
      line: 9,
      detail: expect.stringContaining('docs/gone.md'),
    });
    const outside = resolveLink(link('../../x.md', 2), 'docs/a.md', known, 'p:other');
    expect(linkProblem(link('../../x.md', 2), outside, 'docs/a.md')?.detail).toContain('leaves the project root');
  });

  it('reports nothing for a resolved link', () => {
    expect(linkProblem(link('a.md'), { status: 'resolved', documentId: 'p:x' }, 'docs/a.md')).toBeUndefined();
  });
});
