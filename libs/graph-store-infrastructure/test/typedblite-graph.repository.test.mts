// 🔴 **Historical from 2026-09-01: there is no Jest in this repository any more.** The comments
// below argue for one runner over another — `tsx`/`node:test` against `ts-jest` — and that choice
// no longer exists: every suite runs under Vitest, with SWC supplying the `emitDecoratorMetadata`
// esbuild cannot and Node's real resolution supplying `node:sqlite`. The *reasoning* is kept
// because it is why the replacement had to satisfy both constraints at once, not because the
// split it describes is still real. See ADR-028.
import { beforeEach, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import type { TypeDBLiteDatabase } from '@lean-agile-os/persistence-infrastructure';
import { GraphStoreError } from '../../domain/src/lib/graph.js';
import {
  openGraphStore,
  TypeDBLiteGraphRepository,
} from '../src/lib/typedblite-graph.repository.js';

/**
 * GraphStore against the real engine, not a mock.
 *
 * 🔴 `tsx` with `node:test`, not Jest. Anything reaching the engine reaches `node:sqlite`, which is
 * a builtin only under its prefixed name — Jest strips the prefix and then hunts for a package
 * called `sqlite`. Six suites in this repository had already moved for the same reason; this is the
 * seventh, and the failure message (`Cannot find module 'sqlite'`) names the package it invented.
 *
 * The relation cases matter most: an edge is a TypeQLite relation, and role players are what the
 * change log's canonical encoding must resolve to *entity ids* rather than local row ids. A model
 * of flat entities would have left that path unproven.
 */
describe('TypeDBLiteGraphRepository', () => {
  let database: TypeDBLiteDatabase;
  let repository: TypeDBLiteGraphRepository;

  beforeEach(async () => {
    ({ database } = await openGraphStore({ name: 'graph-store-test' }));
    repository = new TypeDBLiteGraphRepository(database);
  });

  it('round-trips a graph', async () => {
    await repository.createGraph({ graphId: 'g-1', graphName: 'First' });
    assert.deepEqual(await repository.findGraph('g-1'), {
      graphId: 'g-1',
      graphName: 'First',
    });
  });

  it('returns undefined for a graph that does not exist', async () => {
    assert.equal(await repository.findGraph('missing'), undefined);
  });

  it('refuses a graph with no id — it is the key replication agrees on', async () => {
    await assert.rejects(
      () => repository.createGraph({ graphId: '  ', graphName: 'Nameless' }),
      GraphStoreError,
    );
  });

  it('rejects a duplicate graph-id with a code a caller can branch on', async () => {
    await repository.createGraph({ graphId: 'coded', graphName: 'First' });

    await assert.rejects(
      () => repository.createGraph({ graphId: 'coded', graphName: 'Second' }),
      (error: Error & { code?: string; exitCode?: number }) => {
        assert.equal(error.code, 'duplicate-graph');
        assert.equal(error.exitCode, 3);
        assert.doesNotMatch(error.message, /CNT9/);
        return true;
      },
    );
  });

  it('rejects a duplicate graph-id, because @key is a real constraint', async () => {
    await repository.createGraph({ graphId: 'g-1', graphName: 'First' });
    await assert.rejects(() =>
      repository.createGraph({ graphId: 'g-1', graphName: 'Again' }),
    );
  });

  it("lists the nodes of a graph and not another graph's", async () => {
    await repository.createGraph({ graphId: 'g-1', graphName: 'First' });
    await repository.createGraph({ graphId: 'g-2', graphName: 'Second' });
    await repository.addNode({ nodeId: 'n-1', graphId: 'g-1', label: 'A' });
    await repository.addNode({ nodeId: 'n-2', graphId: 'g-1', label: 'B' });
    await repository.addNode({ nodeId: 'n-3', graphId: 'g-2', label: 'C' });

    const nodes = await repository.nodesOf('g-1');
    assert.deepEqual(
      nodes.map((node) => node.nodeId).sort(),
      ['n-1', 'n-2'],
    );
  });

  it('connects two nodes and reads the edge back', async () => {
    await repository.createGraph({ graphId: 'g-1', graphName: 'First' });
    await repository.addNode({ nodeId: 'n-1', graphId: 'g-1', label: 'A' });
    await repository.addNode({ nodeId: 'n-2', graphId: 'g-1', label: 'B' });
    await repository.connect({
      edgeId: 'e-1',
      sourceNodeId: 'n-1',
      targetNodeId: 'n-2',
    });

    assert.deepEqual(await repository.edgesOf('g-1'), [
      { edgeId: 'e-1', sourceNodeId: 'n-1', targetNodeId: 'n-2' },
    ]);
  });

  it('refuses an edge from a node to itself', async () => {
    await assert.rejects(
      () =>
        repository.connect({
          edgeId: 'e-loop',
          sourceNodeId: 'n-1',
          targetNodeId: 'n-1',
        }),
      GraphStoreError,
    );
  });

  it('connecting a node that does not exist is a no-op, not a dangling edge', async () => {
    // TypeQLite quantifies the insert over the match, so an empty match inserts nothing. The point is
    // that no half-formed edge is left behind.
    await repository.createGraph({ graphId: 'g-1', graphName: 'First' });
    await repository.addNode({ nodeId: 'n-1', graphId: 'g-1', label: 'A' });
    await repository.connect({
      edgeId: 'e-1',
      sourceNodeId: 'n-1',
      targetNodeId: 'missing',
    });
    assert.deepEqual(await repository.edgesOf('g-1'), []);
  });

  it('deleting a node takes its edges with it', async () => {
    await repository.createGraph({ graphId: 'g-1', graphName: 'First' });
    await repository.addNode({ nodeId: 'n-1', graphId: 'g-1', label: 'A' });
    await repository.addNode({ nodeId: 'n-2', graphId: 'g-1', label: 'B' });
    await repository.connect({
      edgeId: 'e-1',
      sourceNodeId: 'n-1',
      targetNodeId: 'n-2',
    });

    await repository.deleteNode('n-1');

    assert.deepEqual(await repository.edgesOf('g-1'), []);
    const nodes = await repository.nodesOf('g-1');
    assert.deepEqual(
      nodes.map((node) => node.nodeId),
      ['n-2'],
    );
  });
});
