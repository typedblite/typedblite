// 🔴 **Historical from 2026-09-01: there is no Jest in this repository any more.** The comments
// below argue for one runner over another — `tsx`/`node:test` against `ts-jest` — and that choice
// no longer exists: every suite runs under Vitest, with SWC supplying the `emitDecoratorMetadata`
// esbuild cannot and Node's real resolution supplying `node:sqlite`. The *reasoning* is kept
// because it is why the replacement had to satisfy both constraints at once, not because the
// split it describes is still real.
/**
 * The four transports, exercised through the **real** buses.
 *
 * 🔴 The point of this file is that an operation behaves identically however it is reached. Each
 * case drives the same operations through a different entry point and compares the answers, rather
 * than asserting that the wiring looks right.
 *
 * 🔴 tsx with `node:test`, matching the other guards — `ts-jest` emits decorator metadata that
 * `tsx`/esbuild does not, and a Nest DI failure is invisible under it.
 */
import 'reflect-metadata';
import { describe, it, beforeAll, afterAll } from 'vitest';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { DEFAULT_SEARCH_LIMIT } from '@typedblite/document-store-domain';
import { createDataStoreTool } from '../src/app/data-store-tool.js';
import { runApi, runMcp, runSidecar } from '../src/main.js';

async function markedDirectory(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'data-store-transports-'));
  await mkdir(join(root, '.data'), { recursive: true });
  await writeFile(
    join(root, '.data', 'project.json'),
    JSON.stringify({ version: 1, project: 'transports-test' }),
  );
  return root;
}

/** Feed the sidecar a script of requests and collect its newline-delimited replies. */
async function sidecar(
  root: string,
  requests: readonly Record<string, unknown>[],
): Promise<Record<string, unknown>[]> {
  const input = new PassThrough();
  const output = new PassThrough();
  const collected: string[] = [];
  output.on('data', (chunk) => collected.push(String(chunk)));

  const finished = runSidecar(input, output, { cwd: root });
  for (const request of requests) input.write(`${JSON.stringify(request)}\n`);
  input.end();
  await finished;

  return collected
    .join('')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('data-store transports', () => {
  let root: string;
  let api: INestApplication;
  let base: string;

  beforeAll(async () => {
    root = await markedDirectory();
    process.env['DATA_STORE_PORT'] = '0';
    api = await runApi({ cwd: root });
    const address = api.getHttpServer().address();
    const port = typeof address === 'object' && address ? address.port : 0;
    base = `http://127.0.0.1:${port}/api/data-store`;
  });

  afterAll(async () => {
    await api.close();
    delete process.env['DATA_STORE_PORT'];
    await rm(root, { recursive: true, force: true });
  });

  describe('the sidecar', () => {
    it('answers one envelope per newline-delimited request, in order', async () => {
      const replies = await sidecar(root, [
        { operation: 'graph.create', input: { graph: { graphId: 's1', graphName: 'Sidecar' } } },
        { operation: 'graph.get', input: { 'graph-id': 's1' } },
      ]);

      assert.equal(replies.length, 2);
      assert.equal(replies[0]?.['operation'], 'graph.create');
      assert.equal(replies[1]?.['operation'], 'graph.get');
      assert.equal((replies[1]?.['data'] as { graphName: string }).graphName, 'Sidecar');
    });

    it('reports a failure as an envelope rather than closing the stream', async () => {
      const replies = await sidecar(root, [
        { operation: 'document.search', input: { criteria: {} } },
        { operation: 'graph.get', input: { 'graph-id': 's1' } },
      ]);

      assert.equal(replies[0]?.['status'], 'error');
      // 🔴 The second request still answers. A driver that died on the first bad input would be
      // unusable for exactly the long-lived caller it exists for.
      assert.equal(replies[1]?.['status'], 'success');
    });
  });

  describe('the HTTP transport', () => {
    it('lists the same operations the CLI runtime does', async () => {
      const tool = await createDataStoreTool({ cwd: root });
      try {
        const overHttp = (await (await fetch(`${base}/help`)).json()) as {
          operations: { name: string }[];
        };

        assert.deepEqual(
          overHttp.operations.map((operation) => operation.name).sort(),
          tool.runtime.listOperations().map((operation) => operation.name).sort(),
        );
      } finally {
        await tool.close();
      }
    });

    // 🔴 The envelope is unwrapped here and nowhere else: HTTP returns `data` alone.
    it('returns the data payload, not the envelope', async () => {
      const body = await (await fetch(`${base}/operations/graph.get?graph-id=s1`)).json();

      assert.deepEqual(body, { graphId: 's1', graphName: 'Sidecar' });
    });

    /**
     * 🔴 `GET` must be safe. A caller cannot be allowed to change state by following a link, and a
     * crawler must not be able to write — so a command reached over `GET` is refused rather than
     * quietly executed.
     */
    it('refuses a command over GET with 405, and accepts it over POST', async () => {
      const refused = await fetch(`${base}/operations/graph.create`);
      assert.equal(refused.status, 405);
      assert.equal(((await refused.json()) as { code: string }).code, 'METHOD_NOT_ALLOWED');

      const accepted = await fetch(`${base}/operations/graph.create`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ graph: { graphId: 'h1', graphName: 'Http' } }),
      });
      assert.ok(accepted.ok, `POST returned ${accepted.status}`);
    });

    it('maps a usage error to 400 and keeps the code', async () => {
      const response = await fetch(`${base}/operations/document.search`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ criteria: {} }),
      });

      assert.equal(response.status, 400);
      assert.equal(((await response.json()) as { code: string }).code, 'INVALID_INPUT');
    });

    // An unknown operation is a wrong URL, not a malformed body — 404, not 400.
    it('maps an unknown operation to 404', async () => {
      const response = await fetch(`${base}/operations/nope.nope`);

      assert.equal(response.status, 404);
      assert.equal(((await response.json()) as { code: string }).code, 'UNKNOWN_OPERATION');
    });

    it('serves per-operation help from the same descriptor list', async () => {
      const body = (await (await fetch(`${base}/help/document.search`)).json()) as {
        name: string;
        kind: string;
      };

      assert.equal(body.name, 'document.search');
      assert.equal(body.kind, 'query');
    });

    /**
     * 🔴 A query-string value is parsed only when it is visibly structured. `?graph-id=123` must stay
     * the **string** `"123"` — every scalar in this surface is declared a string, so parsing it to a
     * number would have `validate` reject an id the caller typed correctly.
     */
    it('keeps a numeric-looking query value a string', async () => {
      const created = await fetch(`${base}/operations/graph.create`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ graph: { graphId: '123', graphName: 'Numeric' } }),
      });
      assert.ok(created.ok);

      const body = await (await fetch(`${base}/operations/graph.get?graph-id=123`)).json();

      assert.deepEqual(body, { graphId: '123', graphName: 'Numeric' });
    });

    it('parses a structured query value, so a nested input can be sent over GET', async () => {
      const criteria = encodeURIComponent(JSON.stringify({ kind: 'adr' }));
      const response = await fetch(`${base}/operations/document.search?criteria=${criteria}`);

      assert.ok(response.ok, `search returned ${response.status}`);
      // 🔴 Asserted on the whole result, not on an array. The point of this test is that a nested
      // input survives the GET encoding, and `[]` was previously indistinguishable from "the query
      // never reached the store" — the total is what makes an empty answer readable as one.
      assert.deepEqual(await response.json(), { hits: [], total: 0, limit: DEFAULT_SEARCH_LIMIT });
    });
  });

  it('has no init operation on the sidecar, so a transport cannot create a project', async () => {
    const [reply] = await sidecar(root, [{ operation: 'init', input: { directory: root } }]);

    assert.equal((reply!['error'] as { code: string }).code, 'UNKNOWN_OPERATION');
  });

  it('has no status operation on the sidecar, which would put filesystem paths in a caller\'s hands', async () => {
    const [reply] = await sidecar(root, [{ operation: 'status', input: {} }]);

    assert.equal((reply!['error'] as { code: string }).code, 'UNKNOWN_OPERATION');
  });

  describe('every transport gives the same answer', () => {
    it('agrees on a query across the CLI runtime, the sidecar and HTTP', async () => {
      const tool = await createDataStoreTool({ cwd: root });
      try {
        const viaRuntime = await tool.runtime.dispatch('graph.get', { 'graph-id': 's1' });
        const [viaSidecar] = await sidecar(root, [
          { operation: 'graph.get', input: { 'graph-id': 's1' } },
        ]);
        const viaHttp = await (await fetch(`${base}/operations/graph.get?graph-id=s1`)).json();

        assert.deepEqual(viaRuntime.data, viaSidecar?.['data']);
        assert.deepEqual(viaRuntime.data, viaHttp);
      } finally {
        await tool.close();
      }
    });
  });
});

/** Raw JSON-RPC over the streams `runMcp` is given, with no client library between. */
async function mcp(
  root: string,
  tier: 'read' | 'write' | undefined,
  calls: readonly Record<string, unknown>[],
): Promise<Record<string, any>[]> {
  const input = new PassThrough();
  const output = new PassThrough();
  const collected: string[] = [];
  output.on('data', (chunk) => collected.push(String(chunk)));

  const finished = runMcp(input, output, { cwd: root, ...(tier ? { tier } : {}) });
  const initialize = {
    jsonrpc: '2.0',
    id: 0,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } },
  };
  for (const message of [initialize, { jsonrpc: '2.0', method: 'notifications/initialized' }, ...calls]) {
    input.write(`${JSON.stringify(message)}\n`);
  }
  // 🔴 Wait for the replies, not for a fixed time. Opening the stores takes as long as the machine takes (1.7 s on a
  // Windows runner, against well under 300 ms here), and closing the input before the server has connected loses the
  // replies it had not yet written. A fixed wait passed on fast machines and failed intermittently on slow ones.
  const expected = [0, ...calls.flatMap((call) => (typeof call['id'] === 'number' ? [call['id']] : []))];
  const answered = () => {
    const seen = new Set(
      collected
        .join('')
        .split('\n')
        .filter(Boolean)
        .map((line) => (JSON.parse(line) as { id?: number }).id),
    );
    return expected.every((id) => seen.has(id));
  };
  const started = Date.now();
  while (!answered() && Date.now() - started < 20_000) await new Promise((resolve) => setTimeout(resolve, 25));
  // Closing the input is what ends the server, so the replies are all in once `finished` settles.
  input.end();
  await finished;

  return collected
    .join('')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, any>);
}

describe('data-store MCP transport', () => {
  let root: string;

  beforeAll(async () => {
    root = await markedDirectory();
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('serves the read tier unless a tier is given, and ends when its input does', async () => {
    const replies = await mcp(root, undefined, [{ jsonrpc: '2.0', id: 1, method: 'tools/list' }]);
    const listed = replies.find((reply) => reply['id'] === 1)!;

    assert.deepEqual(
      listed['result'].tools.map((tool: { name: string }) => tool.name).sort(),
      ['document.get', 'document.list', 'document.search', 'graph.edge.list', 'graph.get', 'graph.list', 'graph.node.list'],
    );
  });

  it('answers a call with the same data the sidecar does', async () => {
    await sidecar(root, [
      { operation: 'graph.create', input: { graph: { graphId: 'same', graphName: 'Same' } } },
    ]);
    const viaSidecar = (
      await sidecar(root, [{ operation: 'graph.get', input: { 'graph-id': 'same' } }])
    )[0]!;
    const replies = await mcp(root, 'read', [
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'graph.get', arguments: { 'graph-id': 'same' } } },
    ]);
    const called = replies.find((reply) => reply['id'] === 2)!;

    assert.deepEqual(JSON.parse(called['result'].content[0].text), viaSidecar['data']);
  });

  it('lets the write tier add what the read tier refuses', async () => {
    const add = {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'graph.create', arguments: { graph: { graphId: 'w', graphName: 'W' } } },
    };
    const refused = (await mcp(root, 'read', [add])).find((reply) => reply['id'] === 3)!;
    assert.equal(refused['result'].isError, true);
    assert.equal(
      (await sidecar(root, [{ operation: 'graph.get', input: { 'graph-id': 'w' } }]))[0]!['data'],
      undefined,
      'a refused write must not have reached the store',
    );

    const allowed = (await mcp(root, 'write', [add])).find((reply) => reply['id'] === 3)!;
    assert.equal(allowed['result'].isError, undefined);
  });
});
