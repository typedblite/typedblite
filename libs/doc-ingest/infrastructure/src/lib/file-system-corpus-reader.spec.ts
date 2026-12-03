import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { CorpusError } from '@typedblite/doc-ingest-application';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FileSystemCorpusReader } from './file-system-corpus-reader.js';

let scratch: string;
let root: string;
let outside: string;

const write = (path: string, text = `# ${path}\n`) => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
};
const reader = () => new FileSystemCorpusReader(root, 'acme');
const refusal = async (path: string): Promise<CorpusError> => {
  try {
    await reader().read(path);
  } catch (error) {
    if (error instanceof CorpusError) return error;
    throw error;
  }
  throw new Error(`expected "${path}" to be refused, but it was read`);
};

/** Every path, size and content hash under a directory: what "byte for byte what it was" means. */
function snapshot(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) => {
      const full = join(directory, entry.name);
      if (entry.isSymbolicLink()) return [`${full} -> link`];
      if (entry.isDirectory()) return [`${full}/`, ...snapshot(full)];
      return [`${full} ${statSync(full).size} ${createHash('sha256').update(readFileSync(full)).digest('hex')}`];
    });
}

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'doc-ingest-reader-'));
  root = join(scratch, 'project');
  outside = join(scratch, 'outside');
  mkdirSync(root);
  mkdirSync(outside);
});
afterEach(() => rmSync(scratch, { recursive: true, force: true }));

describe('reading a folder', () => {
  it('reads the .md files depth-first in a stable order, as project-relative forward-slash paths', async () => {
    write(join(root, 'docs', 'b.md'));
    write(join(root, 'docs', 'a.md'));
    write(join(root, 'docs', 'z', 'deep.md'));
    write(join(root, 'docs', 'a', 'inner.md'));
    write(join(root, 'docs', 'notes.txt'));

    const corpus = await reader().read('docs');

    expect(corpus.files.map((file) => file.path)).toEqual(['docs/a.md', 'docs/a/inner.md', 'docs/b.md', 'docs/z/deep.md']);
    expect(corpus.files[0]).toEqual({ path: 'docs/a.md', text: '# ' + join(root, 'docs', 'a.md') + '\n' });
    expect(corpus.excluded).toEqual([]);
    expect(corpus.unreadable).toEqual([]);
    expect(corpus.scope).toEqual({ path: 'docs', folder: true });
  });

  it('gives the same answer on a second read', async () => {
    write(join(root, 'docs', 'a.md'));
    write(join(root, 'docs', 'b', 'c.md'));
    expect(await reader().read('docs')).toEqual(await reader().read('docs'));
  });

  it('excludes node_modules and .git, and names them', async () => {
    write(join(root, 'docs', 'kept.md'));
    write(join(root, 'docs', 'node_modules', 'pkg', 'README.md'));
    write(join(root, 'docs', '.git', 'notes.md'));

    const corpus = await reader().read('docs');

    expect(corpus.files.map((file) => file.path)).toEqual(['docs/kept.md']);
    expect(corpus.excluded).toEqual([
      { path: 'docs/.git', reason: '.git' },
      { path: 'docs/node_modules', reason: 'node_modules' },
    ]);
  });

  it('reads the project root itself with ".", and paths still start at the root', async () => {
    write(join(root, 'README.md'));
    write(join(root, 'docs', 'a.md'));
    const corpus = await reader().read('.');
    expect(corpus.files.map((file) => file.path)).toEqual(['README.md', 'docs/a.md']);
    expect(corpus.scope).toEqual({ path: '', folder: true });
  });

  it('does not follow a symbolic link met in the walk, and names it', async () => {
    write(join(root, 'docs', 'real.md'));
    write(join(outside, 'secret.md'), 'secret');
    symlinkSync(outside, join(root, 'docs', 'escape'), 'dir');
    symlinkSync(join(outside, 'secret.md'), join(root, 'docs', 'secret.md'));

    const corpus = await reader().read('docs');

    expect(corpus.files.map((file) => file.path)).toEqual(['docs/real.md']);
    expect(corpus.excluded).toEqual([
      { path: 'docs/escape', reason: 'symbolic link' },
      { path: 'docs/secret.md', reason: 'symbolic link' },
    ]);
    expect(corpus.files.map((file) => file.text).join('')).not.toContain('secret');
  });
});

describe('reading one file', () => {
  it('reads exactly that file and sweeps nothing else', async () => {
    write(join(root, 'docs', 'a.md'), 'A');
    write(join(root, 'docs', 'b.md'), 'B');
    const corpus = await reader().read('docs/a.md');
    expect(corpus.files).toEqual([{ path: 'docs/a.md', text: 'A' }]);
    expect(corpus.scope).toEqual({ path: 'docs/a.md', folder: false });
  });

  it('refuses a file that is not .md, by name', async () => {
    write(join(root, 'docs', 'notes.txt'));
    const error = await refusal('docs/notes.txt');
    expect(error.code).toBe('not-markdown');
    expect(error.message).toContain('docs/notes.txt');
    expect(error.exitCode).toBe(3);
  });
});

describe('a path that is refused', () => {
  it('is refused as not found when nothing is there', async () => {
    const error = await refusal('docs/nothing');
    expect(error.code).toBe('path-not-found');
    expect(error.message).toContain('not found');
    expect(error.exitCode).toBe(3);
  });

  it.each([['..'], ['../outside'], ['docs/../../outside'], ['../does-not-exist'], ['/etc/does-not-exist-either']])('is refused when it climbs out of the root: %s', async (path) => {
    write(join(outside, 'x.md'));
    mkdirSync(join(root, 'docs'));
    const error = await refusal(path);
    expect(error.code).toBe('path-outside-project');
  });

  it('is refused when it is an absolute path elsewhere', async () => {
    write(join(outside, 'x.md'));
    expect((await refusal(join(outside, 'x.md'))).code).toBe('path-outside-project');
    expect((await refusal(outside)).code).toBe('path-outside-project');
  });

  it('is allowed when it is an absolute path that is inside the root', async () => {
    write(join(root, 'docs', 'a.md'), 'A');
    expect((await reader().read(join(root, 'docs', 'a.md'))).files).toEqual([{ path: 'docs/a.md', text: 'A' }]);
  });

  it('is refused when it is a symbolic link, even to a file inside the root', async () => {
    write(join(root, 'docs', 'a.md'));
    symlinkSync(join(root, 'docs', 'a.md'), join(root, 'link.md'));
    expect((await refusal('link.md')).code).toBe('path-outside-project');
  });

  it('is refused when a symlinked ancestor takes it outside the root', async () => {
    write(join(outside, 'x.md'), 'secret');
    symlinkSync(outside, join(root, 'via'), 'dir');
    expect((await refusal('via/x.md')).code).toBe('path-outside-project');
    expect((await refusal('via')).code).toBe('path-outside-project');
  });
});

describe('a project that cannot be read', () => {
  it('is "ingest could not run" when the project root does not exist', async () => {
    const error = await new FileSystemCorpusReader(join(scratch, 'gone'), 'acme').read('docs').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CorpusError);
    expect((error as CorpusError).code).toBe('ingest-could-not-run');
    expect((error as CorpusError).exitCode).toBe(1);
  });

  const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  const posix = process.platform !== 'win32';

  it.skipIf(asRoot || !posix)('is "ingest could not run" when the folder named cannot be listed', async () => {
    write(join(root, 'locked', 'a.md'));
    chmodSync(join(root, 'locked'), 0o000);
    try {
      expect((await refusal('locked')).code).toBe('ingest-could-not-run');
    } finally {
      chmodSync(join(root, 'locked'), 0o755);
    }
  });

  it.skipIf(asRoot || !posix)('reports a file it cannot read and carries on with the rest', async () => {
    write(join(root, 'docs', 'ok.md'), 'ok');
    write(join(root, 'docs', 'locked.md'), 'no');
    chmodSync(join(root, 'docs', 'locked.md'), 0o000);
    try {
      const corpus = await reader().read('docs');
      expect(corpus.files.map((file) => file.path)).toEqual(['docs/ok.md']);
      expect(corpus.unreadable).toEqual([{ path: 'docs/locked.md', reason: 'EACCES' }]);
    } finally {
      chmodSync(join(root, 'docs', 'locked.md'), 0o644);
    }
  });
});

describe('the reader never writes', () => {
  it('leaves a scratch tree byte for byte what it was, across every kind of read and refusal', async () => {
    write(join(root, 'docs', 'a.md'));
    write(join(root, 'docs', 'node_modules', 'x.md'));
    write(join(root, 'docs', 'notes.txt'));
    write(join(outside, 'secret.md'));
    symlinkSync(outside, join(root, 'docs', 'escape'), 'dir');
    const before = snapshot(scratch);

    await reader().read('docs');
    await reader().read('docs/a.md');
    await reader().read('.');
    for (const path of ['docs/notes.txt', 'docs/missing', '..', join(outside, 'secret.md')]) await refusal(path);

    expect(snapshot(scratch)).toEqual(before);
  });

  // The scan is the guard for a write added later by someone who never ran the spec above on that path.
  const WRITES = /\b(writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|mkdir|mkdirSync|mkdtemp|rm|rmSync|rmdir|unlink|unlinkSync|rename|renameSync|copyFile|copyFileSync|truncate|ftruncate|symlink|link|chmod|chown|utimes|lutimes|cp|cpSync|open|openSync|opendir)\s*\(/;

  it('has no file-system write in its source', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'file-system-corpus-reader.ts'), 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('*') && !line.trim().startsWith('//'))
      .join('\n');
    expect(source.match(WRITES)).toBeNull();
  });

  it('only imports the reading half of node:fs/promises', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'file-system-corpus-reader.ts'), 'utf8');
    const imported = /import \{([^}]*)\} from 'node:fs\/promises'/.exec(source)?.[1]?.split(',').map((name) => name.trim()).filter(Boolean).sort();
    expect(imported).toEqual(['lstat', 'readFile', 'readdir', 'realpath']);
  });

  it.each([
    ['await writeFile(path, text);'],
    ['await mkdir(dir);'],
    ['await rm(path, { recursive: true });'],
    ['fs.unlinkSync(path);'],
    ['await open(path, "w");'],
  ])('the scan catches %s', (line) => {
    expect(line.match(WRITES)).not.toBeNull();
  });

  it('carries the namespace it was given', () => {
    expect(reader().namespace).toBe('acme');
  });
});
