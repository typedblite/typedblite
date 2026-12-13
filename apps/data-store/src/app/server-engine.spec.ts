import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { DataStoreRuntimeModule } from './data-store-runtime.module.js';
import { runtimeOptionsFor, serverFromEnvironment } from './data-store-tool.js';
import { markerFor } from './project-marker.js';

/** `DATA_STORE_ENGINE=typedb` keeps both stores on a TypeDB server (ADR-019, Phase 03). Live runs are in `libs/acceptance`. */
const SERVER = {
  DATA_STORE_ENGINE: 'typedb',
  TYPEDB_URL: 'http://typedb:8000',
  TYPEDB_DATABASE: 'docs',
  TYPEDB_USERNAME: 'admin',
  TYPEDB_PASSWORD: 'secret-password',
};

const message = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected a throw');
};

describe('serverFromEnvironment', () => {
  it('keeps the stores in files by default, and for typedblite', () => {
    expect(serverFromEnvironment({})).toBeUndefined();
    expect(serverFromEnvironment({ DATA_STORE_ENGINE: 'typedblite' })).toBeUndefined();
    expect(serverFromEnvironment({ DATA_STORE_ENGINE: '' })).toBeUndefined();
  });

  it('reads the server from the four variables for typedb', () => {
    expect(serverFromEnvironment(SERVER)).toEqual({
      address: 'http://typedb:8000',
      database: 'docs',
      username: 'admin',
      password: 'secret-password',
    });
  });

  it('names every variable that is missing, and never the password', () => {
    const text = message(() =>
      serverFromEnvironment({ ...SERVER, TYPEDB_DATABASE: undefined, TYPEDB_URL: '' }),
    );
    expect(text).toContain('TYPEDB_URL, TYPEDB_DATABASE are not set');
    expect(text).not.toContain('secret-password');
    expect(message(() => serverFromEnvironment({ ...SERVER, TYPEDB_PASSWORD: undefined }))).toContain(
      'TYPEDB_PASSWORD is not set',
    );
  });

  it('refuses an engine it does not know, naming the two it does', () => {
    expect(message(() => serverFromEnvironment({ DATA_STORE_ENGINE: 'postgres' }))).toBe(
      "DATA_STORE_ENGINE is 'postgres': it takes 'typedblite' (the default) or 'typedb'.",
    );
  });
});

describe('runtimeOptionsFor', () => {
  const project = { root: '/work/project', namespace: 'project' };

  it('passes the server on to the runtime module when the engine is typedb', () => {
    expect(runtimeOptionsFor(project, markerFor(), SERVER).server).toMatchObject({ database: 'docs' });
    expect(runtimeOptionsFor(project, markerFor(), {}).server).toBeUndefined();
  });

  it('needs no server in an unmarked directory, which composes no store', () => {
    expect(runtimeOptionsFor(undefined, markerFor(), { DATA_STORE_ENGINE: 'postgres' })).toEqual({});
  });
});

describe('DataStoreRuntimeModule on a TypeDB server', () => {
  const dirs: string[] = [];
  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('fails when the server cannot be reached, and writes no store file in its place', async () => {
    const root = await mkdtemp(join(tmpdir(), 'data-store-server-'));
    dirs.push(root);
    const options = runtimeOptionsFor({ root, namespace: 'project' }, markerFor(), {
      ...SERVER,
      TYPEDB_URL: 'http://127.0.0.1:1',
    });

    const error = await DataStoreRuntimeModule.forWorkspace(options).then(
      () => undefined,
      (failure: unknown) => failure as Error,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error?.message).not.toContain('secret-password');
    expect(await readdir(root)).toEqual([]);
  });
});
