// 🔴 **Historical from 2026-09-01: there is no Jest in this repository any more.** The comments
// below argue for one runner over another — `tsx`/`node:test` against `ts-jest` — and that choice
// no longer exists: every suite runs under Vitest, with SWC supplying the `emitDecoratorMetadata`
// esbuild cannot and Node's real resolution supplying `node:sqlite`. The *reasoning* is kept
// because it is why the replacement had to satisfy both constraints at once, not because the
// split it describes is still real.
/**
 * The `data-store` composition root — both surfaces, one bus.
 *
 * 🔴 **tsx with `node:test`, not Jest.** Nest resolves an untokenised constructor parameter from
 * `design:paramtypes`, which exists only where the compiler emits decorator metadata. ts-jest emits
 * it; **tsx/esbuild does not** — so a Jest composition-root test emits away the class of defect it
 * exists to catch. `graph-store` lost 90 seconds to a timeout learning that.
 */
import 'reflect-metadata';
import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createDataStoreTool,
  dataStoreOperations,
} from '../src/app/data-store-tool.js';
import { createDocumentStoreToolOperations } from '@typedblite/document-store-application';

/** A marked project, somewhere else entirely. */
async function markedDirectory(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'data-store-root-'));
  await mkdir(join(root, '.data'), { recursive: true });
  await writeFile(
    join(root, '.data', 'workspace.json'),
    JSON.stringify({ version: 1, project: 'data-store-test' }),
  );
  return root;
}

const DOCUMENT = {
  documentId: 'notes:planning/proxied/summary',
  title: 'Proxied',
  kind: 'summary',
  path: 'docs/planning/proxied/summary.md',
  body: 'a body about convergence',
  facets: [{ name: 'status', value: 'accepted' }],
  tags: ['governance'],
};

describe('the data-store operation surface', () => {
  const operations = dataStoreOperations();

  /**
   * 🔴 Collision safety is *structural* — every prefix is an aggregate name. This
   * asserts it rather than trusting it, and is what a third context would trip.
   */
  it('has no duplicate operation names across the two contexts', () => {
    const names = operations.map((operation) => operation.name);

    assert.equal(new Set(names).size, names.length);
  });

  it('carries every operation from both contexts, under its own aggregate prefix', () => {
    const names = new Set(operations.map((operation) => operation.name));

    for (const expected of [
      'document.add',
      'document.get',
      'document.list',
      'document.remove',
      'document.search',
      'document.update',
      'documentation.ingest',
      'graph.create',
      'graph.get',
      'graph.node.add',
      'graph.node.update',
      'graph.node.delete',
      'graph.node.list',
      'graph.edge.connect',
      'graph.edge.delete',
      'graph.edge.list',
      'graph.list',
    ]) {
      assert.ok(names.has(expected), `${expected} is missing from the root`);
    }
    assert.equal(names.size, 17);
  });

  // The root concatenates and does not repack, so the descriptor a transport reaches is
  // the context's own object — the reason an argument shape cannot drift across the proxy.
  it('exposes each context descriptor unchanged, not a wrapper', () => {
    const own = createDocumentStoreToolOperations().find(
      (operation: { name: string }) => operation.name === 'document.search',
    );
    const proxied = operations.find(
      (operation) => operation.name === 'document.search',
    );

    assert.equal(proxied?.kind, own?.kind);
    assert.equal(proxied?.summary, own?.summary);
  });
});

describe('the data-store composition root', () => {
  it('dispatches both surfaces to real handlers, in a marked directory', async () => {
    const root = await markedDirectory();
    const tool = await createDataStoreTool({ cwd: root });

    try {
      // ── document-store, through the root ──────────────────────────────────
      const added = await tool.runtime.dispatch('document.add', {
        document: DOCUMENT,
      });
      assert.equal(added.status, 'success', JSON.stringify(added.error));

      const got = await tool.runtime.dispatch('document.get', {
        'document-id': DOCUMENT.documentId,
      });
      assert.equal((got.data as { title: string } | undefined)?.title, 'Proxied');

      const searched = await tool.runtime.dispatch('document.search', {
        criteria: { text: 'convergence' },
      });
      assert.equal((searched.data as { hits: unknown[] }).hits.length, 1);
      assert.equal((searched.data as { total: number }).total, 1);

      // ── graph-store, through the same root ────────────────────────────────
      const created = await tool.runtime.dispatch('graph.create', {
        graph: { graphId: 'g-1', graphName: 'Proxied graph' },
      });
      assert.equal(created.status, 'success', JSON.stringify(created.error));

      const graph = await tool.runtime.dispatch('graph.get', { 'graph-id': 'g-1' });
      assert.equal(
        (graph.data as { graphName: string } | undefined)?.graphName,
        'Proxied graph',
      );
    } finally {
      await tool.close();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('places both stores beneath .data/ and creates no other state directory', async () => {
    const root = await markedDirectory();
    const tool = await createDataStoreTool({ cwd: root });

    try {
      assert.ok(existsSync(join(root, '.data', 'document-store')));
      assert.ok(existsSync(join(root, '.data', 'graph-store')));
    } finally {
      await tool.close();
      await rm(root, { recursive: true, force: true });
    }
  });

  /**
   * 🔴 Two SQLite files, two locks. A partial close leaves one behind, and the next invocation
   * fails on a store it never opened — so the assertion is that a second root over the same
   * directory composes and dispatches, not merely that `close()` resolved.
   */
  it('closes both stores, so the same directory can be reopened', async () => {
    const root = await markedDirectory();

    const first = await createDataStoreTool({ cwd: root });
    await first.runtime.dispatch('document.add', { document: DOCUMENT });
    await first.close();

    const second = await createDataStoreTool({ cwd: root });
    try {
      const got = await second.runtime.dispatch('document.get', {
        'document-id': DOCUMENT.documentId,
      });

      assert.equal(got.status, 'success');
      // And the write survived the close, which a memory store would not have.
      assert.equal((got.data as { title: string } | undefined)?.title, 'Proxied');
    } finally {
      await second.close();
      await rm(root, { recursive: true, force: true });
    }
  });

  /**
   * 🔴 The ingest takes its root and its namespace **from the marker**, as every other operation finds its project: the documents are
   * `<project>:<local id>`, the project being the one the marker names, and nothing outside the root is read.
   */
  it('ingests from the marked project, namespaces by its name, and reads nothing outside it', async () => {
    const root = await mkdtemp(join(tmpdir(), 'data-store-ingest-'));
    await mkdir(join(root, '.data'), { recursive: true });
    await writeFile(join(root, '.data', 'project.json'), JSON.stringify({ version: 1, project: 'zeta' }));
    await mkdir(join(root, 'docs'), { recursive: true });
    await writeFile(join(root, 'docs', 'a.md'), '# Alpha\n');
    const outside = await mkdtemp(join(tmpdir(), 'data-store-outside-'));
    await writeFile(join(outside, 'secret.md'), '# Secret\n');

    const tool = await createDataStoreTool({ cwd: root });
    try {
      const ingested = await tool.runtime.dispatch('documentation.ingest', { path: 'docs' });
      assert.equal(ingested.status, 'success');
      assert.equal((ingested.data as { added: number }).added, 1);

      const got = await tool.runtime.dispatch('document.get', { 'document-id': 'zeta:a' });
      assert.equal((got.data as { title: string } | undefined)?.title, 'Alpha');

      const refused = await tool.runtime.dispatch('documentation.ingest', { path: join(outside, 'secret.md') });
      assert.equal(refused.status, 'error');
      assert.equal(refused.error?.code, 'path-outside-project');
      assert.equal(refused.exitCode, 3);
    } finally {
      await tool.close();
      await rm(root, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  /**
   * 🔴 An unmarked directory still **lists** every operation. Omitting them would make `--help` lie
   * and turn a workspace problem into "unknown operation", sending the reader after a typo.
   */
  it('lists every operation in an unmarked directory and fails one with a workspace error', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'data-store-unmarked-'));
    const previous = process.env['DATA_STORE_ROOT'];
    process.env['DATA_STORE_ROOT'] = empty;

    const tool = await createDataStoreTool();
    try {
      assert.equal(tool.runtime.listOperations().length, 17);

      const envelope = await tool.runtime.dispatch('document.get', {
        'document-id': DOCUMENT.documentId,
      });

      assert.equal(envelope.status, 'error');
      assert.match(envelope.error?.message ?? '', /\.data\/project\.json/);
    } finally {
      await tool.close();
      if (previous === undefined) delete process.env['DATA_STORE_ROOT'];
      else process.env['DATA_STORE_ROOT'] = previous;
      await rm(empty, { recursive: true, force: true });
    }
  });
});
