import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { projectFile } from '../src/doc-graph/project-file';

const root = resolve('/work/project');

describe('projectFile (feature invariant 4: nothing is read outside the project, whatever the store says)', () => {
  it('resolves a path inside the project to the file to open', () => {
    expect(projectFile(root, 'docs/a.md')).toBe(join(root, 'docs', 'a.md'));
    expect(projectFile(root, 'a.md')).toBe(join(root, 'a.md'));
    expect(projectFile(root, 'docs\\sub\\a.md')).toBe(join(root, 'docs', 'sub', 'a.md'));
    expect(projectFile(root, 'docs//a.md')).toBe(join(root, 'docs', 'a.md'));
    expect(projectFile(root, './docs/a.md')).toBe(join(root, 'docs', 'a.md'));
  });

  it('refuses an absolute path, in every form a machine writes one', () => {
    for (const path of ['/etc/passwd', '\\windows\\system32', 'C:\\Users\\x\\a.md', 'c:/a.md', 'C:a.md', '\\\\server\\share\\a.md', '//server/share/a.md']) {
      expect(projectFile(root, path), path).toBeUndefined();
    }
  });

  it('refuses a path that climbs out of the project, wherever the dots are', () => {
    for (const path of ['..', '../a.md', '../../etc/passwd', 'docs/../../a.md', 'docs/..', 'docs\\..\\..\\a.md', 'a/b/../../../c']) {
      expect(projectFile(root, path), path).toBeUndefined();
    }
  });

  it('refuses a path that is empty, holds a NUL, or names the root itself', () => {
    for (const path of ['', 'docs/a\0.md', '.', './', 'docs/..']) expect(projectFile(root, path), JSON.stringify(path)).toBeUndefined();
  });

  it('allows a name that only looks like a climb, and resolves a root that is itself relative', () => {
    expect(projectFile(root, 'docs/..a.md')).toBe(join(root, 'docs', '..a.md'));
    expect(projectFile(root, 'docs/a..b/c.md')).toBe(join(root, 'docs', 'a..b', 'c.md'));
    expect(projectFile('project', 'a.md')).toBe(resolve('project', 'a.md'));
  });
});
