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
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const execFileAsync = promisify(execFile);
const APP = join(import.meta.dirname, '..');
const BIN = join(APP, 'out', 'main.js');

/**
 * `data-store`, driven as a real process from a project that is **not this repository**.
 *
 * 🔴 **"It composes" and "it composes anywhere" are different claims.** The seven tests in
 * `composition-root.test.mts` all run inside this workspace and cannot catch what this file is for:
 * a packaged-asset defect is reachable **only** from outside, because a schema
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
      // DATA_STORE_ROOT is an explicit root, so it would hide marker discovery. `env` adds to it, and a
      // test of discovery passes `DATA_STORE_ROOT: ''` (an empty override counts as absent).
      env: { ...process.env, DATA_STORE_ROOT: cwd, ...env },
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
      documentId: 'notes:planning/outside/summary',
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
      ['document.get', '--document-id', 'notes:nothing'],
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

    const env = { DATA_STORE_MARKER_DIR: '.acme', DATA_STORE_ROOT: '' };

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
        DATA_STORE_ROOT: '',
      });

      assert.equal(code, 1);
      assert.match(stderr, /DATA_STORE_MARKER_DIR/);
      assert.doesNotMatch(stderr, /at Object\./);
    });
  });
});

/**
 * MCP over stdio, against the real binary: the protocol is the process's stdout, so a stray byte there
 * (a log line, a Nest banner) breaks the client, and only a spawned process can show that.
 */
describe('the data-store binary as an MCP server', () => {
  const connect = async (args: readonly string[], cwd: string) => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [BIN, ...args],
      cwd,
      env: { ...(process.env as Record<string, string>), DATA_STORE_ROOT: cwd },
      stderr: 'pipe',
    });
    const client = new Client({ name: 'binary-test', version: '0.0.0' });
    await client.connect(transport);
    return client;
  };
  const text = (result: unknown): string =>
    ((result as { content: { text: string }[] }).content)[0]!.text;

  it('offers the queries by default and refuses a command', async () => {
    const client = await connect(['--mcp'], project);
    try {
      const { tools } = await client.listTools();
      assert.deepEqual(
        tools.map((tool) => tool.name).sort(),
        ['document.get', 'document.list', 'document.search', 'graph.edge.list', 'graph.get', 'graph.list', 'graph.node.list'],
      );

      const refused = await client.callTool({ name: 'graph.create', arguments: {} });
      assert.equal(refused.isError, true);
      assert.match(text(refused), /--mcp-write/);
    } finally {
      await client.close();
    }
  });

  it('writes and reads back through the same stores with --mcp-write', async () => {
    const client = await connect(['--mcp', '--mcp-write'], project);
    try {
      const { tools } = await client.listTools();
      assert.equal(tools.length, 17);

      const created = await client.callTool({
        name: 'graph.create',
        arguments: { graph: { graphId: 'mcp', graphName: 'Over MCP' } },
      });
      assert.equal(created.isError, undefined, text(created));

      const got = await client.callTool({ name: 'graph.get', arguments: { 'graph-id': 'mcp' } });
      assert.equal(JSON.parse(text(got)).graphName, 'Over MCP');
    } finally {
      await client.close();
    }

    // The CLI sees what the agent wrote: one set of stores, one dispatch path.
    const viaCli = await run(['graph.get', '--graph-id', 'mcp'], project);
    assert.equal(envelope(viaCli.stdout).data.graphName, 'Over MCP');
  });

  it('answers an invalid call with the operation\'s own error code', async () => {
    const client = await connect(['--mcp'], project);
    try {
      const result = await client.callTool({ name: 'document.search', arguments: { criteria: {} } });
      assert.equal(result.isError, true);
      assert.equal(JSON.parse(text(result)).code, 'INVALID_INPUT');
    } finally {
      await client.close();
    }
  });

  it('explains an unmarked directory when a tool is called, as every other transport does', async () => {
    const client = await connect(['--mcp'], bare);
    try {
      const result = await client.callTool({ name: 'graph.get', arguments: { 'graph-id': 'g' } });
      assert.equal(result.isError, true);
      assert.match(text(result), /not one|project\.json/);
    } finally {
      await client.close();
    }
  });

  it('refuses --mcp-write on its own, as a tier and not a mode', async () => {
    const { code, stderr } = await run(['--mcp-write'], project);

    assert.equal(code, 2);
    assert.match(stderr, /--mcp-write is a tier, not a mode/);
  });

  it('names --mcp among the modes when one is misspelt', async () => {
    const { code, stderr } = await run(['--mpc'], project);

    assert.equal(code, 2);
    assert.match(stderr, /--mcp/);
  });
});

/**
 * `data-store init`, run as the process a person types it into. Spawned for the reason the rest of this file
 * is: the first defect of the tool this one is modelled on, naming a project `.`, was reachable only by
 * passing a relative path to a built binary.
 */
describe('data-store init', () => {
  const fresh = () => mkdtempSync(join(tmpdir(), 'data-store-init-'));
  // No DATA_STORE_ROOT: `init` must not need a project, and the helper adds one by default.
  const init = (args: readonly string[], cwd: string, env: Record<string, string> = {}) =>
    run(['init', ...args], cwd, { DATA_STORE_ROOT: '', ...env });

  it('marks the working directory, then lets an operation run there', async () => {
    const dir = fresh();
    try {
      const marked = await init([], dir);
      assert.equal(marked.code, 0, marked.stderr);
      assert.equal(JSON.parse(marked.stdout).created, true);
      assert.ok(existsSync(join(dir, '.data', 'project.json')));

      // Found by walking up, as every later run does: no DATA_STORE_ROOT to hide a mistake.
      const created = await run(
        ['graph.create', '--json', JSON.stringify({ graph: { graphId: 'g', graphName: 'G' } })],
        dir,
        { DATA_STORE_ROOT: '' },
      );
      assert.equal(created.code, 0, created.stderr);
      const got = await run(['graph.get', '--graph-id', 'g'], dir, { DATA_STORE_ROOT: '' });
      assert.equal(envelope(got.stdout).data.graphName, 'G');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('names the project after the directory when given `.`, not `.`', async () => {
    const dir = fresh();
    try {
      const { code, stdout } = await init(['.'], dir);

      assert.equal(code, 0);
      assert.notEqual(JSON.parse(stdout).project, '.');
      assert.match(JSON.parse(stdout).project, /^data-store-init-/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is idempotent and keeps an edited name', async () => {
    const dir = fresh();
    try {
      await init(['--project', 'first'], dir);
      const again = await init(['--project', 'second'], dir);

      assert.equal(again.code, 0);
      assert.equal(JSON.parse(again.stdout).created, false);
      assert.equal(JSON.parse(again.stdout).project, 'first');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('honours DATA_STORE_MARKER_DIR', async () => {
    const dir = fresh();
    try {
      const { code } = await init([], dir, { DATA_STORE_MARKER_DIR: '.acme' });

      assert.equal(code, 0);
      assert.ok(existsSync(join(dir, '.acme', 'project.json')));
      assert.equal(existsSync(join(dir, '.data')), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a directory that does not exist, with exit 2 and nothing created', async () => {
    const dir = fresh();
    try {
      const { code, stderr } = await init([join(dir, 'nope')], dir);

      assert.equal(code, 2);
      assert.match(stderr, /not an existing directory/);
      assert.equal(existsSync(join(dir, 'nope')), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is what an unmarked directory is told to run', async () => {
    const { stdout } = await run(['graph.get', '--graph-id', 'g'], bare, { DATA_STORE_ROOT: '' });

    assert.match(envelope(stdout).error.message, /data-store init/);
    assert.match(envelope(stdout).error.message, /\.data\/project\.json/);
  });

  it('is not an operation, so no other transport can create a project', async () => {
    const help = await run(['--help'], project);

    assert.doesNotMatch(help.stdout, /^\s*init\b/m);
  });
});

describe('data-store status', () => {
  const fresh = () => mkdtempSync(join(tmpdir(), 'data-store-status-'));
  const status = (args: readonly string[], cwd: string, env: Record<string, string> = {}) =>
    run(['status', ...args], cwd, { DATA_STORE_ROOT: '', ...env });

  it('says a directory is not a project, exits 1, and a script can then run init', async () => {
    const dir = fresh();
    try {
      const before = await status([], dir);
      assert.equal(before.code, 1);
      assert.equal(JSON.parse(before.stdout).initialised, false);

      assert.equal((await run(['init'], dir, { DATA_STORE_ROOT: '' })).code, 0);

      const after = await status([], dir);
      assert.equal(after.code, 0);
      assert.equal(JSON.parse(after.stdout).initialised, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('names the same project root an operation runs against, from a directory below it', async () => {
    const dir = fresh();
    try {
      await run(['init', '--project', 'above'], dir, { DATA_STORE_ROOT: '' });
      const below = join(dir, 'a', 'b');
      mkdirSync(below, { recursive: true });

      const reported = JSON.parse((await status([], below)).stdout);
      assert.equal(reported.project, 'above');
      assert.equal(reported.stores.graph, false);

      // The operation writes its store beneath the root `status` named, not beneath `below`.
      await run(['graph.create', '--json', JSON.stringify({ graph: { graphId: 'g', graphName: 'G' } })], below, { DATA_STORE_ROOT: '' });
      assert.equal(existsSync(join(reported.root, '.data', 'graph-store')), true);
      assert.equal(existsSync(join(below, '.data')), false);
      assert.equal(JSON.parse((await status([], below)).stdout).stores.graph, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('shows no stores until some other command runs, and then both, as the README says', async () => {
    const dir = fresh();
    try {
      await run(['init'], dir, { DATA_STORE_ROOT: '' });
      const stores = async () => JSON.parse((await status([], dir)).stdout).stores;

      // Neither `init` nor `status` creates a store.
      assert.deepEqual(await stores(), { document: false, graph: false });
      // 🔴 The app opens both stores at start-up, so even `--help` creates both, and a store is never made alone.
      await run(['--help'], dir, { DATA_STORE_ROOT: '' });
      assert.deepEqual(await stores(), { document: true, graph: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a directory that does not exist, with exit 2', async () => {
    const { code, stderr } = await status([join(bare, 'nope')], bare);

    assert.equal(code, 2);
    assert.match(stderr, /not an existing directory/);
  });
});
