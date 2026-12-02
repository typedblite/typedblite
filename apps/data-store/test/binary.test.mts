import { describe, it, beforeAll, afterAll } from 'vitest';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  mkdtempSync,
  rmSync,
  existsSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const execFileAsync = promisify(execFile);
const APP = join(import.meta.dirname, '..');
const BIN = join(APP, 'out', 'main.js');

/**
 * `data-store`, driven as a real process from a project that is **not this repository**.
 *
 * 🔴 **"It composes" and "it composes anywhere" are different claims.** The seven tests in
 * `composition-root.test.mts` all run inside this workspace and cannot catch what this file is for:
 * MVP Workspace Init's packaged-asset defect was reachable **only** from outside, because a schema
 * resolves from the source tree here and from `dist` everywhere else.
 *
 * 🔴 **Spawned, never imported.** Two of a sibling app's three worst failures were invisible in-process — a
 * `main` field pointing at a file that did not exist, and Nest aborting bootstrap with
 * `logger: false` so the process exited 1 with **zero bytes on both streams**. A test that calls
 * `runCli()` sees neither.
 */
interface RunResult {
  readonly code: number | string;
  readonly stdout: string;
  readonly stderr: string;
}

const run = async (
  args: readonly string[],
  cwd: string,
  env: Record<string, string> = {},
): Promise<RunResult> => {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [BIN, ...args], {
      cwd,
      // MVP_REPO_ROOT is an explicit root, so it would hide marker discovery. `env` adds to it, and a
      // test of discovery passes `MVP_REPO_ROOT: ''` (an empty override counts as absent).
      env: { ...process.env, MVP_REPO_ROOT: cwd, ...env },
    });
    return { code: 0, stdout, stderr };
  } catch (caught) {
    const error = caught as { code?: number | string; stdout?: string; stderr?: string };
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
};
const envelope = (stdout: string) => JSON.parse(stdout.trim().split('\n').pop() ?? '');

/** A marked project somewhere else entirely — the marker file the app looks for. */
const markProject = (root: string, directory = '.data'): string => {
  mkdirSync(join(root, directory), { recursive: true });
  writeFileSync(
    join(root, directory, 'project.json'),
    `${JSON.stringify({ version: 1, project: 'data-store-binary-test' }, null, 2)}\n`,
  );
  return root;
};

let project: string;
let bare: string;
beforeAll(() => {
  project = markProject(mkdtempSync(join(tmpdir(), 'data-store-project-')));
  bare = mkdtempSync(join(tmpdir(), 'data-store-bare-'));
});
afterAll(() => {
  rmSync(project, { recursive: true, force: true });
  rmSync(bare, { recursive: true, force: true });
});

describe('the data-store binary, run from outside this repository', () => {
  /**
   * 🔴 `npm run data-store -- <operation>` expands to `main.js --cli <operation>`, and `runOneShot`
   * takes the **first** argument as the operation and rejects anything starting with `-`. So the
   * script failed with `INVALID_ARGUMENTS: An operation is required` while the operation sat one
   * position further along. Found on 2026-09-01 by running the command `docs/apps/data-store`
   * documents.
   */
  it('accepts the --cli flag its own npm script passes', async () => {
    const { code, stdout } = await run(['--cli', 'graph.get', '--graph-id', 'absent'], project);

    assert.equal(code, 0);
    assert.equal(envelope(stdout).operation, 'graph.get');
  });

  it('lists every operation from both contexts under one binary', async () => {
    const { code, stdout } = await run(['--help'], project);

    assert.equal(code, 0);
    assert.match(stdout, /document\.add/);
    assert.match(stdout, /document\.search/);
    assert.match(stdout, /document\.remove/);
    assert.match(stdout, /graph\.create/, 'graph operations must be reachable through data-store');
    assert.match(stdout, /graph\.edge\.list/);
  });

  /**
   * 🔴 **The test the packaged assets exist for, and it needs both surfaces to catch both.**
   *
   * `readSchemaFile` has no cwd-relative candidate any more, so a schema missing from
   * `webpack.config.js` fails at database open. Shipping one of two would look entirely fine until
   * whichever context was forgotten got used — which is why this exercises `document-store` **and**
   * `graph-store` in the same directory rather than trusting one to stand for the other.
   */
  it('stores and finds a document, from a project that is not this repository', async () => {
    const document = {
      documentId: 'lean-agile-os:planning/outside/summary',
      title: 'Written from elsewhere',
      kind: 'summary',
      path: 'docs/planning/outside/summary.md',
      body: 'a body mentioning quiescence exactly once',
      facets: [{ name: 'status', value: 'accepted' }],
      tags: ['governance'],
    };

    const added = await run(
      ['document.add', '--json', JSON.stringify({ document })],
      project,
    );
    assert.equal(added.code, 0, added.stderr);
    assert.equal(envelope(added.stdout).status, 'success');

    const found = await run(
      ['document.search', '--json', JSON.stringify({ criteria: { text: 'quiescence' } })],
      project,
    );
    assert.equal(found.code, 0, found.stderr);
    const result = envelope(found.stdout).data;
    assert.equal(result.hits.length, 1);
    assert.equal(result.hits[0].title, 'Written from elsewhere');
    // The total crosses the binary boundary too — this test's whole point is that the document
    // written from elsewhere is genuinely in the corpus, and a page of one proves less than a
    // corpus of one.
    assert.equal(result.total, 1);
  });

  it('creates and reads back a graph, in the same project', async () => {
    const created = await run(
      [
        'graph.create',
        '--json',
        JSON.stringify({ graph: { graphId: 'g-outside', graphName: 'Outside' } }),
      ],
      project,
    );
    assert.equal(created.code, 0, created.stderr);

    const got = await run(['graph.get', '--graph-id', 'g-outside'], project);
    assert.equal(got.code, 0, got.stderr);
    assert.equal(envelope(got.stdout).data.graphName, 'Outside');
  });

  it('puts both stores beneath the project marker, and writes nothing into this repository', () => {
    const beneathMarker = readdirSync(join(project, '.data'));

    assert.ok(beneathMarker.includes('document-store'));
    assert.ok(beneathMarker.includes('graph-store'));
    assert.equal(existsSync(join(project, '.mvp')), false);
    assert.equal(
      existsSync(join(APP, '.data')),
      false,
      'the binary must not create state beside its own source',
    );
  });

  /**
   * 🔴 A workspace problem must read as one. Omitting domain operations in an unmarked directory
   * would make `--help` lie and turn this into "unknown operation", sending the reader after a typo.
   */
  it('fails a domain operation in an unmarked directory with the message naming the file to create', async () => {
    const { code, stdout, stderr } = await run(
      ['document.get', '--document-id', 'lean-agile-os:nothing'],
      bare,
    );

    assert.notEqual(code, 0);
    const output = `${stdout}${stderr}`;
    assert.match(output, /\.data\/project\.json/);
    assert.doesNotMatch(output, /at Object\./, 'a stack trace is not a usable message');
  });

  it('still lists every operation in an unmarked directory', async () => {
    const { code, stdout } = await run(['--help'], bare);

    assert.equal(code, 0);
    assert.match(stdout, /document\.add/);
    assert.match(stdout, /graph\.create/);
  });

  it('distinguishes an unknown operation from a workspace failure', async () => {
    const { code, stdout } = await run(['document.nonsense'], project);

    assert.notEqual(code, 0);
    assert.equal(envelope(stdout).error.code, 'UNKNOWN_OPERATION');
  });

  /**
   * 🔴 `.data` is only the default. A project marked with another directory is found by walking up
   * to it, its stores go beneath it, and a directory with only the *other* marker is not a project.
   */
  describe('with another marker directory', () => {
    let acme: string;
    beforeAll(() => {
      acme = markProject(mkdtempSync(join(tmpdir(), 'data-store-acme-')), '.acme');
      mkdirSync(join(acme, 'nested', 'deeper'), { recursive: true });
    });
    afterAll(() => rmSync(acme, { recursive: true, force: true }));

    const env = { DATA_STORE_MARKER_DIR: '.acme', MVP_REPO_ROOT: '' };

    it('finds the project by walking up, and keeps both stores beneath that directory', async () => {
      const created = await run(
        ['graph.create', '--json', JSON.stringify({ graph: { graphId: 'g', graphName: 'G' } })],
        join(acme, 'nested', 'deeper'),
        env,
      );
      assert.equal(created.code, 0, created.stderr);

      const got = await run(['graph.get', '--graph-id', 'g'], acme, env);
      assert.equal(envelope(got.stdout).data.graphName, 'G');

      const beneath = readdirSync(join(acme, '.acme'));
      assert.ok(beneath.includes('graph-store'));
      assert.equal(existsSync(join(acme, '.data')), false);
    });

    it('does not take a directory marked only with the default for a project', async () => {
      const { code, stdout } = await run(['graph.get', '--graph-id', 'g'], project, env);

      assert.notEqual(code, 0);
      const message = envelope(stdout).error.message as string;
      assert.match(message, /\.acme\/project\.json/);
      assert.doesNotMatch(message, /\.data/, 'the hint names the directory in use, not the default');
    });

    it('refuses an unusable marker directory by name, not with a stack trace', async () => {
      const { code, stderr } = await run(['--help'], acme, {
        DATA_STORE_MARKER_DIR: 'a/b',
        MVP_REPO_ROOT: '',
      });

      assert.equal(code, 1);
      assert.match(stderr, /DATA_STORE_MARKER_DIR/);
      assert.doesNotMatch(stderr, /at Object\./);
    });
  });
});
