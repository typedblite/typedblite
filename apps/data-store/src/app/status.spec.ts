import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { initProject } from './init.js';
import { parseStatusArguments, projectStatus, runStatus } from './status.js';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'data-store-status-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('projectStatus', () => {
  it('reports a project, its marker and which stores exist yet', async () => {
    await initProject({ directory: root, project: 'demo' });

    const status = await projectStatus({ directory: root });

    expect(status).toEqual({
      initialised: true,
      root,
      project: 'demo',
      markerVersion: 1,
      markerFile: join(root, '.data', 'project.json'),
      stores: { document: false, graph: false },
    });
  });

  it('sees a store once it has been created', async () => {
    await initProject({ directory: root });
    await mkdir(join(root, '.data', 'graph-store'));

    const status = await projectStatus({ directory: root });

    expect(status.initialised && status.stores).toEqual({ document: false, graph: true });
  });

  it('finds the project from a directory below it, as the operations do', async () => {
    await initProject({ directory: root });
    const below = join(root, 'a', 'b');
    await mkdir(below, { recursive: true });

    const status = await projectStatus({ directory: below });

    expect(status.initialised && status.root).toBe(root);
  });

  it('says why a directory is not a project, rather than failing', async () => {
    const status = await projectStatus({ directory: root, markerDirectory: '.nothing-here' });

    expect(status.initialised).toBe(false);
    expect(!status.initialised && status.problem).toContain('.nothing-here/project.json');
  });

  it('reports a damaged marker as not initialised and says it is damaged, never as absent', async () => {
    await mkdir(join(root, '.data'));
    await writeFile(join(root, '.data', 'project.json'), '{not json');

    const status = await projectStatus({ directory: root });

    expect(status.initialised).toBe(false);
    expect(!status.initialised && status.problem).toMatch(/project\.json/);
  });

  it('uses the marker directory it is given', async () => {
    await initProject({ directory: root, markerDirectory: '.acme' });

    expect((await projectStatus({ directory: root, markerDirectory: '.acme' })).initialised).toBe(true);
    expect((await projectStatus({ directory: root })).initialised).toBe(false);
  });

  it('refuses a directory that does not exist', async () => {
    await expect(projectStatus({ directory: join(root, 'nope') })).rejects.toThrow(/not an existing directory/);
  });
});

describe('parseStatusArguments', () => {
  it('reads an optional directory', () => {
    expect(parseStatusArguments([])).toEqual({});
    expect(parseStatusArguments(['app'])).toEqual({ directory: 'app' });
  });

  it.each([
    [['--json'], /Unknown option '--json'/],
    [['a', 'b'], /second/],
  ])('refuses %j', (argv, message) => {
    expect(() => parseStatusArguments(argv)).toThrow(message);
  });
});

describe('runStatus', () => {
  const streams = () => {
    const out: string[] = [];
    const err: string[] = [];
    return {
      out,
      err,
      stdout: new PassThrough().on('data', (chunk) => out.push(String(chunk))),
      stderr: new PassThrough().on('data', (chunk) => err.push(String(chunk))),
    };
  };

  it('prints one JSON line and exits 0 for a project', async () => {
    await initProject({ directory: root });
    const { stdout, stderr, out } = streams();

    expect(await runStatus([root], stdout, stderr)).toBe(0);
    expect(JSON.parse(out.join('')).initialised).toBe(true);
  });

  it('prints the same shape and exits 1 when there is no project, so a script can branch on it', async () => {
    const { stdout, stderr, out } = streams();

    expect(await runStatus([root], stdout, stderr, '.nothing-here')).toBe(1);
    expect(JSON.parse(out.join('')).initialised).toBe(false);
  });

  it('exits 2 on a usage problem, with nothing on stdout', async () => {
    const { stdout, stderr, out, err } = streams();

    expect(await runStatus(['--bogus'], stdout, stderr)).toBe(2);
    expect(out).toEqual([]);
    expect(err.join('')).toMatch(/^data-store status: Unknown option/);
  });

  it('exits 2 and names the directory on stderr when it does not exist', async () => {
    const { stdout, stderr, out, err } = streams();

    expect(await runStatus([join(root, 'missing')], stdout, stderr)).toBe(2);
    expect(out).toEqual([]);
    expect(err.join('')).toMatch(/^data-store status: '.*missing' is not an existing directory/);
  });
});
