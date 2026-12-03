import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PassThrough } from 'node:stream';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runApi, runRepl, runSidecar } from '../main.js';

/**
 * The transports, in process. `test/binary.test.mts` spawns the built binary; this proves the
 * composition the binary boots.
 *
 * 🔴 **Both stores, every time.** `.data/document-store/` and `.data/graph-store/` are separate
 * SQLite files with separate locks, so a partial close leaves one behind and the next invocation
 * fails on a store it never opened. Each test therefore gets its own marked directory.
 */
describe('data-store transports', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'data-store-app-'));
    await mkdir(join(dir, '.data'), { recursive: true });
    await writeFile(
      join(dir, '.data', 'project.json'),
      `${JSON.stringify({ version: 1, project: 'data-store-spec' }, null, 2)}\n`,
      'utf8',
    );
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('answers a newline-delimited JSON request on the sidecar transport', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let text = '';
    output.on('data', (chunk: Buffer | string) => (text += String(chunk)));

    const finished = runSidecar(input, output, { cwd: dir });
    input.write(
      `${JSON.stringify({ operation: 'document.search', input: { criteria: { kind: 'adr' } } })}\n`,
    );
    input.end();
    await finished;

    const envelope = JSON.parse(text.trim().split('\n')[0] ?? '{}');
    expect(envelope.operation).toBe('document.search');
  });

  it('reports an unknown operation in the envelope rather than exiting the driver', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let text = '';
    output.on('data', (chunk: Buffer | string) => (text += String(chunk)));

    const finished = runSidecar(input, output, { cwd: dir });
    input.write(`${JSON.stringify({ operation: 'nope.not.real' })}\n`);
    input.write(`${JSON.stringify({ operation: 'graph.not.real' })}\n`);
    input.end();
    await finished;

    const lines = text.trim().split('\n').map((line) => JSON.parse(line));
    expect(lines[0].status).toBe('error');
    // 🔴 Still answering afterwards. A long-lived driver that exits on one bad request takes every
    // later request with it.
    expect(lines).toHaveLength(2);
  });

  it('runs a REPL to completion when its input ends', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let text = '';
    output.on('data', (chunk: Buffer | string) => (text += String(chunk)));

    const finished = runRepl(input, output, { cwd: dir });
    input.write('help\n');
    input.end();
    await finished;

    expect(text).toContain('CQRS-TOOL');
  });

  it('boots the HTTP transport on a free port, serves help, and closes', async () => {
    const previous = process.env['DATA_STORE_PORT'];
    process.env['DATA_STORE_PORT'] = '0';
    try {
      const app = await runApi({ cwd: dir });
      const address = app.getHttpServer().address() as { port: number };

      const response = await fetch(
        `http://127.0.0.1:${address.port}/api/data-store/help`,
      );

      expect(response.ok).toBe(true);
      await app.close();
    } finally {
      if (previous === undefined) delete process.env['DATA_STORE_PORT'];
      else process.env['DATA_STORE_PORT'] = previous;
    }
  });
});
