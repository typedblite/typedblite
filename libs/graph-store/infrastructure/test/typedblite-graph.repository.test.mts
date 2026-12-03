// 🔴 **Historical from 2026-09-01: there is no Jest in this repository any more.** The comments
// below argue for one runner over another — `tsx`/`node:test` against `ts-jest` — and that choice
// no longer exists: every suite runs under Vitest, with SWC supplying the `emitDecoratorMetadata`
// esbuild cannot and Node's real resolution supplying `node:sqlite`. The *reasoning* is kept
// because it is why the replacement had to satisfy both constraints at once, not because the
// split it describes is still real.
import { beforeEach, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { requiredRowString, type TypeDBLiteDatabase } from '@typedblite/node-host';
import { EdgeNotFoundError, GraphStoreError, NodeNotFoundError, type GraphNode } from '../../domain/src/lib/graph.js';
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

/** Everything the store holds about an edge, read by its own id and not by walking to a node: a ghost shows here and nowhere else. */
async function edgeRows(database: TypeDBLiteDatabase): Promise<string[]> {
  const result = await database.query('match $e isa graph-edge, has edge-id $i; select $i;');
  return result.rows.map((row) => requiredRowString(row, 'i')).sort();
}

/** An update whose last statement is invalid TypeQL, so it fails after the old attributes were dropped. */
class BreakingRepository extends TypeDBLiteGraphRepository {
  protected override nodeRewrite(clean: GraphNode): string {
    return clean.label.includes('BREAK') ? 'insert this is not typeql;' : super.nodeRewrite(clean);
  }
}

/** What `updateNode` would be with no transaction: the same statements, one at a time. */
class NaiveRepository extends BreakingRepository {
  public override async updateNode(node: GraphNode): Promise<void> {
    const database = (this as unknown as { database: TypeDBLiteDatabase }).database;
    const id = `has node-id "${node.nodeId}"`;
    await database.execute(`match $n isa graph-node, ${id}, has node-facet $f; delete has $f of $n;`);
    await database.execute(`match $n isa graph-node, ${id}, has node-revision $r; delete has $r of $n;`);
    await database.execute(`match $n isa graph-node, ${id}, has node-label $l; delete has $l of $n;`);
    await database.execute(this.nodeRewrite(node));
  }
}

describe('the graph additions (ADR-016 D8)', () => {
  let database: TypeDBLiteDatabase;
  let repository: BreakingRepository;

  beforeEach(async () => {
    ({ database } = await openGraphStore({ name: 'graph-additions' }));
    repository = new BreakingRepository(database);
    await repository.createGraph({ graphId: 'g', graphName: 'G' });
  });

  const node = (nodeId: string, extra: Partial<GraphNode> = {}): GraphNode => ({ nodeId, graphId: 'g', label: nodeId.toUpperCase(), ...extra });

  describe('node facets and revision', () => {
    it('round-trips facets (normalised, de-duplicated, in a stable order) and a revision', async () => {
      await repository.addNode(node('a', { facets: [{ name: 'Status', value: ' Accepted ' }, { name: 'kind', value: 'adr' }, { name: 'status', value: 'accepted' }], revision: '1-abc' }));
      assert.deepEqual(await repository.nodesOf('g'), [
        { nodeId: 'a', graphId: 'g', label: 'A', facets: [{ name: 'kind', value: 'adr' }, { name: 'status', value: 'accepted' }], revision: '1-abc' },
      ]);
    });

    it('a node with neither reads exactly as before: no facets and no revision key at all', async () => {
      await repository.addNode(node('a'));
      const [read] = await repository.nodesOf('g');
      assert.deepEqual(read, { nodeId: 'a', graphId: 'g', label: 'A' });
      assert.equal('facets' in (read as object), false);
      assert.equal('revision' in (read as object), false);
    });

    it('lists nodes with and without facets together, each with its own', async () => {
      await repository.addNode(node('a', { facets: [{ name: 'k', value: 'v' }], revision: '1-a' }));
      await repository.addNode(node('b'));
      await repository.addNode(node('c', { revision: '1-c' }));
      const byId = new Map((await repository.nodesOf('g')).map((entry) => [entry.nodeId, entry]));
      assert.deepEqual(byId.get('a')?.facets, [{ name: 'k', value: 'v' }]);
      assert.equal(byId.get('b')?.revision, undefined);
      assert.equal(byId.get('c')?.revision, '1-c');
      assert.equal(byId.get('c')?.facets, undefined);
    });

    it('refuses a facet name with a colon, a blank name and a blank revision, by name', async () => {
      await assert.rejects(() => repository.addNode(node('a', { facets: [{ name: 'a:b', value: 'x' }] })), /contains ':'/);
      await assert.rejects(() => repository.addNode(node('a', { facets: [{ name: ' ', value: 'x' }] })), /needs a name/);
      await assert.rejects(() => repository.addNode(node('a', { revision: ' ' })), /blank revision/);
    });
  });

  describe('edge labels', () => {
    it('round-trips a label, and an edge without one reads without the key', async () => {
      await repository.addNode(node('a'));
      await repository.addNode(node('b'));
      await repository.addNode(node('c'));
      await repository.connect({ edgeId: 'a|extends|b', sourceNodeId: 'a', targetNodeId: 'b', label: 'extends' });
      await repository.connect({ edgeId: 'b|?|c', sourceNodeId: 'b', targetNodeId: 'c' });
      const byId = new Map((await repository.edgesOf('g')).map((edge) => [edge.edgeId, edge]));
      assert.equal(byId.get('a|extends|b')?.label, 'extends');
      assert.equal('label' in (byId.get('b|?|c') as object), false);
    });

    it('refuses a blank label', async () => {
      await repository.addNode(node('a'));
      await repository.addNode(node('b'));
      await assert.rejects(() => repository.connect({ edgeId: 'e', sourceNodeId: 'a', targetNodeId: 'b', label: ' ' }), /blank label/);
    });
  });

  describe('updateNode', () => {
    const wired = async () => {
      await repository.addNode(node('a'));
      await repository.addNode(node('b', { facets: [{ name: 'status', value: 'draft' }], revision: '1-old' }));
      await repository.addNode(node('c'));
      await repository.connect({ edgeId: 'a|links-to|b', sourceNodeId: 'a', targetNodeId: 'b', label: 'links-to' });
      await repository.connect({ edgeId: 'b|links-to|c', sourceNodeId: 'b', targetNodeId: 'c', label: 'links-to' });
    };
    const read = async (id: string) => (await repository.nodesOf('g')).find((entry) => entry.nodeId === id);

    it('replaces label, facets and revision, and drops what the new node no longer has', async () => {
      await wired();
      await repository.updateNode(node('b', { label: 'B2', facets: [{ name: 'owner', value: 'two' }], revision: '2-new' }));
      assert.deepEqual(await read('b'), { nodeId: 'b', graphId: 'g', label: 'B2', facets: [{ name: 'owner', value: 'two' }], revision: '2-new' });
      await repository.updateNode(node('b', { label: 'B3' }));
      assert.deepEqual(await read('b'), { nodeId: 'b', graphId: 'g', label: 'B3' });
    });

    it('🔴 keeps the edges pointing at the node and from it', async () => {
      await wired();
      await repository.updateNode(node('b', { label: 'B2', revision: '2-new' }));
      assert.deepEqual((await repository.edgesOf('g')).map((edge) => edge.edgeId).sort(), ['a|links-to|b', 'b|links-to|c']);
      assert.deepEqual(await edgeRows(database), ['a|links-to|b', 'b|links-to|c']);
    });

    it('refuses a node nothing holds, by code, and adds nothing', async () => {
      await assert.rejects(
        () => repository.updateNode(node('ghost')),
        (error: unknown) => error instanceof NodeNotFoundError && error.code === 'node-not-found' && error.exitCode === 3,
      );
      assert.deepEqual(await repository.nodesOf('g'), []);
    });

    it('🔴 one transaction: a failure after the old attributes were dropped leaves the old node', async () => {
      await wired();
      await assert.rejects(() => repository.updateNode(node('b', { label: 'BREAK', facets: [{ name: 'x', value: 'y' }], revision: '2-new' })));
      assert.deepEqual(await read('b'), { nodeId: 'b', graphId: 'g', label: 'B', facets: [{ name: 'status', value: 'draft' }], revision: '1-old' });
      assert.deepEqual(await edgeRows(database), ['a|links-to|b', 'b|links-to|c']);
    });

    it('🔴 checked to fail: the same update with no transaction leaves a node with no label, facets or revision', async () => {
      const naive = new NaiveRepository(database);
      await wired();
      await assert.rejects(() => naive.updateNode(node('b', { label: 'BREAK', revision: '2-new' })));
      const half = (await repository.nodesOf('g')).find((entry) => entry.nodeId === 'b');
      assert.equal(half, undefined, 'a node with no label is not even listed, which is how a half-written node looks');
    });
  });

  describe('deleteNode', () => {
    it('🔴 removes every edge touching the node, outgoing and incoming, and leaves no ghost row', async () => {
      await repository.addNode(node('a'));
      await repository.addNode(node('b'));
      await repository.addNode(node('c'));
      await repository.addNode(node('d'));
      await repository.connect({ edgeId: 'a|x|b', sourceNodeId: 'a', targetNodeId: 'b' });
      await repository.connect({ edgeId: 'b|x|c', sourceNodeId: 'b', targetNodeId: 'c' });
      await repository.connect({ edgeId: 'c|x|d', sourceNodeId: 'c', targetNodeId: 'd' });

      await repository.deleteNode('b');

      assert.deepEqual(await edgeRows(database), ['c|x|d'], 'read by their own id, so a ghost would show');
      assert.deepEqual((await repository.nodesOf('g')).map((entry) => entry.nodeId).sort(), ['a', 'c', 'd']);
    });

    it('a node nothing holds is not an error', async () => {
      await repository.deleteNode('ghost');
    });

    it('a node added again after a delete starts with no edges', async () => {
      await repository.addNode(node('a'));
      await repository.addNode(node('b'));
      await repository.connect({ edgeId: 'a|x|b', sourceNodeId: 'a', targetNodeId: 'b' });
      await repository.deleteNode('b');
      await repository.addNode(node('b'));
      assert.deepEqual(await repository.edgesOf('g'), []);
    });
  });

  describe('deleteEdge', () => {
    it('removes that edge and no other, and refuses an id nothing holds', async () => {
      await repository.addNode(node('a'));
      await repository.addNode(node('b'));
      await repository.connect({ edgeId: 'a|x|b', sourceNodeId: 'a', targetNodeId: 'b' });
      await repository.connect({ edgeId: 'a|y|b', sourceNodeId: 'a', targetNodeId: 'b' });
      await repository.deleteEdge('a|x|b');
      assert.deepEqual(await edgeRows(database), ['a|y|b']);
      await assert.rejects(
        () => repository.deleteEdge('a|x|b'),
        (error: unknown) => error instanceof EdgeNotFoundError && error.code === 'edge-not-found' && error.exitCode === 3,
      );
      assert.deepEqual((await repository.nodesOf('g')).length, 2);
    });
  });

  describe('listGraphs', () => {
    it('pages in id order with the total, and refuses a bad limit or offset', async () => {
      for (const id of ['c', 'a', 'b']) await repository.createGraph({ graphId: `g-${id}`, graphName: id.toUpperCase() });
      const first = await repository.listGraphs({ limit: 2 });
      assert.deepEqual(first.graphs.map((graph) => graph.graphId), ['g', 'g-a']);
      assert.equal(first.total, 4);
      assert.deepEqual((await repository.listGraphs({ limit: 2, offset: 2 })).graphs.map((graph) => graph.graphId), ['g-b', 'g-c']);
      assert.deepEqual((await repository.listGraphs({})).limit, 100);
      await assert.rejects(() => repository.listGraphs({ limit: 0 }), /positive whole number/);
      await assert.rejects(() => repository.listGraphs({ offset: -1 }), /zero or a positive/);
    });
  });
});
