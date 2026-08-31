import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  SqliteEngine,
  serveChangeStream,
} from '@lean-agile-os/typeqlite-runtime';
import { openGraphStore } from '../src/lib/typeqlite-graph.repository.js';

/**
 * 🔴 Goal 4: the port proven by a real consumer.
 *
 * Two `graph-store` processes, each with its own Nest CQRS context and its own TypeQLite store,
 * replicating duplex against a hub. Every write goes through a **Command**; every read through a
 * **Query**. Nothing here drives the interpreter directly, which is what separates this from every
 * earlier suite — the capability is exercised the way an application uses it.
 *
 * This suite lives here rather than beside the engine because the engine must not depend on a
 * consumer to prove itself. Nx refuses that outright, and it is right to.
 */
const HERE = fileURLToPath(new URL('.', import.meta.url));

const runNode = (args: string[]) =>
  new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', join(HERE, 'fixtures', 'graph-store-node.mts'), ...args],
      { env: { ...process.env, TSX_TSCONFIG_PATH: join(HERE, '../../../../../tsconfig.base.json') } },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += String(c)));
    child.stderr.on('data', (c) => (stderr += String(c)));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });

describe('two graph-store processes converge through a hub', () => {
  it('🔴 each sees the other’s node, via Commands and Queries only', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'graph-store-sync-'));

    // The hub is a graph-store too, so the schema is applied and the change stream serves its log.
    const hubEngine = new SqliteEngine(join(dir, 'hub.db'));
    await openGraphStore({ engine: hubEngine });
    const stream = serveChangeStream(hubEngine.changeLog, { pollMs: 40 });
    const port = await stream.port;
    const url = `http://127.0.0.1:${port}`;

    const names = ['alpha', 'beta'];
    const results = await Promise.all(
      names.map((prefix) =>
        runNode([join(dir, `${prefix}.db`), url, prefix, String(names.length)]),
      ),
    );

    for (const [index, result] of results.entries()) {
      assert.equal(
        result.code,
        0,
        `node ${names[index]} did not converge — stdout=${result.stdout} stderr=${result.stderr}`,
      );
      assert.deepEqual(
        JSON.parse(result.stdout),
        ['alpha', 'beta'],
        `node ${names[index]} saw ${result.stdout}`,
      );
    }

    await stream.close();
    await hubEngine.close();
  });
});
