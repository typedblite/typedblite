import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CommandUsageError, initProject, parseInitArguments, runInit } from './init.js';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'data-store-init-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const read = (path: string) => readFile(path, 'utf8');

describe('initProject', () => {
  it('marks a directory, naming the project after it', async () => {
    const result = await initProject({ directory: root });

    expect(result.created).toBe(true);
    expect(result.root).toBe(root);
    expect(JSON.parse(await read(join(root, '.data', 'project.json')))).toEqual({
      version: 1,
      project: result.project,
    });
    expect(result.project).toMatch(/^data-store-init-/);
  });

  it('takes the project name from --project', async () => {
    const result = await initProject({ directory: root, project: 'my-app' });

    expect(result.project).toBe('my-app');
  });

  it('is idempotent, and does not rewrite a name a person edited', async () => {
    await initProject({ directory: root, project: 'first' });
    const again = await initProject({ directory: root, project: 'second' });

    expect(again.created).toBe(false);
    expect(again.project).toBe('first');
    expect(again.gitignoreWritten).toBe(false);
  });

  it('ignores the stores but tracks the marker', async () => {
    const result = await initProject({ directory: root });

    expect(result.gitignoreWritten).toBe(true);
    const rules = (await read(join(root, '.data', '.gitignore'))).split('\n');
    expect(rules).toEqual(expect.arrayContaining(['*', '!project.json', '!.gitignore']));
  });

  it('leaves an existing .gitignore in the marker directory alone', async () => {
    await mkdir(join(root, '.data'));
    await writeFile(join(root, '.data', '.gitignore'), 'mine\n');

    const result = await initProject({ directory: root });

    expect(result.gitignoreWritten).toBe(false);
    expect(await read(join(root, '.data', '.gitignore'))).toBe('mine\n');
  });

  it('uses the marker directory it is given', async () => {
    const result = await initProject({ directory: root, markerDirectory: '.acme' });

    expect(result.markerFile).toBe(join(root, '.acme', 'project.json'));
    expect((await read(result.markerFile)).length).toBeGreaterThan(0);
  });

  it('refuses a directory that does not exist, and creates nothing', async () => {
    const missing = join(root, 'projcts', 'app');

    await expect(initProject({ directory: missing })).rejects.toBeInstanceOf(CommandUsageError);
    await expect(read(join(root, 'projcts'))).rejects.toThrow();
  });

  it('refuses a file where a directory is wanted', async () => {
    await writeFile(join(root, 'file'), '');

    await expect(initProject({ directory: join(root, 'file') })).rejects.toBeInstanceOf(CommandUsageError);
  });

  it('tells the person to name the project when the directory name cannot be one', async () => {
    const spaced = join(root, 'my project');
    await mkdir(spaced);

    await expect(initProject({ directory: spaced })).rejects.toThrow(/--project <name>/);
    expect((await initProject({ directory: spaced, project: 'my-project' })).project).toBe('my-project');
  });

  it('refuses a damaged marker rather than repairing it', async () => {
    await mkdir(join(root, '.data'));
    await writeFile(join(root, '.data', 'project.json'), '{not json');

    await expect(initProject({ directory: root })).rejects.toThrow();
    expect(await read(join(root, '.data', 'project.json'))).toBe('{not json');
  });
});

describe('parseInitArguments', () => {
  it('reads a directory and a project name in either order', () => {
    expect(parseInitArguments(['app', '--project', 'x'])).toEqual({ directory: 'app', project: 'x' });
    expect(parseInitArguments(['--project', 'x', 'app'])).toEqual({ directory: 'app', project: 'x' });
    expect(parseInitArguments([])).toEqual({});
  });

  it.each([
    [['--project'], /needs a name/],
    [['--project', '--other'], /needs a name/],
    [['--project', 'a', '--project', 'b'], /twice/],
    [['--bogus'], /Unknown option '--bogus'/],
    [['a', 'b'], /second/],
  ])('refuses %j', (argv, message) => {
    expect(() => parseInitArguments(argv)).toThrow(message);
  });
});

describe('runInit', () => {
  const streams = () => {
    const out: string[] = [];
    const err: string[] = [];
    const stdout = new PassThrough().on('data', (chunk) => out.push(String(chunk)));
    const stderr = new PassThrough().on('data', (chunk) => err.push(String(chunk)));
    return { stdout, stderr, out, err };
  };

  it('prints the result as one JSON line and exits 0', async () => {
    const { stdout, stderr, out } = streams();

    expect(await runInit([root], stdout, stderr)).toBe(0);
    expect(JSON.parse(out.join('')).created).toBe(true);
  });

  it('reports a usage problem on stderr and exits 2', async () => {
    const { stdout, stderr, out, err } = streams();

    expect(await runInit(['--bogus'], stdout, stderr)).toBe(2);
    expect(out).toEqual([]);
    expect(err.join('')).toMatch(/^data-store init: Unknown option/);
  });

  it('reports a damaged marker by its own message and exits 1', async () => {
    await mkdir(join(root, '.data'));
    await writeFile(join(root, '.data', 'project.json'), '{not json');
    const { stdout, stderr, err } = streams();

    expect(await runInit([root], stdout, stderr)).toBe(1);
    expect(err.join('')).toContain('project.json');
  });

  it('honours the marker directory it is given', async () => {
    const { stdout, stderr, out } = streams();

    expect(await runInit([root], stdout, stderr, '.acme')).toBe(0);
    expect(JSON.parse(out.join('')).markerFile).toBe(join(root, '.acme', 'project.json'));
  });
});
