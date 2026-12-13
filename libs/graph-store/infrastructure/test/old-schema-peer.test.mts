import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSchemaDatabase, requiredRowString, type TypeDBLiteDatabase } from '@typedblite/node-host';
import { SqliteEngine, serveChangeStream, TypeDBLiteReplicator } from '@typedblite/runtime';
import {
  openGraphStore,
  readGraphStoreSchema,
  TypeDBLiteGraphRepository,
} from '../src/lib/typedblite-graph.repository.js';

/**
 * 🔴 ADR-016 left this unchecked: what does a peer that has **not applied the schema addition** do with a replicated node that carries
 * `node-facet` and `node-revision`, and an edge that carries `edge-label`? Phase 03 measured it (`measurements/old-schema-peer.mjs`)
 * and this pins the answer, so a change in the engine's behaviour shows here and not in a store somebody upgraded.
 *
 * The answer: the old peer **applies** the change and **keeps** the attributes, **cannot read them by name** until it opens the store
 * under the new schema, and then reads all of it. It is never broken, and its own writes still replicate.
 */
const ADDITIONS = ['node-facet', 'node-revision', 'edge-label'];

/** The schema as it was before this phase: the real file with the three attributes, and their `owns`, taken out. */
function schemaBeforeThisPhase(): string {
  let text = readGraphStoreSchema();
  for (const name of ADDITIONS) {
    text = text.replace(new RegExp(`(?:#[^\\n]*\\n)*attribute ${name}, value string;\\n`, 'g'), '');
    text = text.replace(new RegExp(`\\n    owns ${name}(?: @card\\([^)]*\\))?(?=[,;])[,;]?`, 'g'), '');
  }
  return text;
}

const rows = async (database: TypeDBLiteDatabase, text: string, key: string) =>
  (await database.query(text)).rows.map((row) => requiredRowString(row, key)).sort();

describe('a peer that has not applied the new graph schema', () => {
  it('the stand-in really is the old schema', () => {
    const old = schemaBeforeThisPhase();
    for (const name of ADDITIONS) assert.equal(old.includes(name), false, `${name} is still in the old schema`);
    assert.match(old, /owns owning-graph-id/);
    assert.match(old, /owns edge-id @key/);
  });

  it('applies and keeps a replicated facet, revision and label, reads them once it upgrades, and its own writes still replicate', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'graph-old-peer-'));
    const hub = new SqliteEngine(join(dir, 'hub.db'));
    await openGraphStore({ engine: hub });
    const stream = serveChangeStream(hub.changeLog, { pollMs: 40 });
    const url = `http://127.0.0.1:${await stream.port}`;
    const sync = (engine: SqliteEngine) => new TypeDBLiteReplicator(engine.changeLog, url, 60).replicateOnce({ direction: 'duplex', timeoutMs: 10_000 });

    const freshEngine = new SqliteEngine(join(dir, 'new.db'));
    const { database: fresh } = await openGraphStore({ engine: freshEngine });
    const writer = new TypeDBLiteGraphRepository(fresh);
    await writer.createGraph({ graphId: 'g', graphName: 'G' });
    for (const id of ['a', 'b']) {
      await writer.addNode({ nodeId: id, graphId: 'g', label: id, facets: [{ name: 'status', value: 'accepted' }], revision: '1-abc' });
    }
    await writer.connect({ edgeId: 'a|extends|b', sourceNodeId: 'a', targetNodeId: 'b', label: 'extends' });
    await sync(freshEngine);

    // The old peer: the schema as it was.
    let oldEngine = new SqliteEngine(join(dir, 'old.db'));
    let { database: oldDatabase } = await openSchemaDatabase({ name: 'old', engine: oldEngine }, schemaBeforeThisPhase());
    const pulled = await sync(oldEngine);
    assert.equal(pulled.applied > 0, true, 'the old peer applied the changes rather than refusing them');
    assert.equal(pulled.conflicts, 0);
    assert.deepEqual(await rows(oldDatabase, 'match $n isa graph-node, has node-id $i; select $i;', 'i'), ['a', 'b']);
    assert.deepEqual(await rows(oldDatabase, 'match $e isa graph-edge, has edge-id $i; select $i;', 'i'), ['a|extends|b']);
    await assert.rejects(
      () => oldDatabase.query('match $n isa graph-node, has node-facet $f; select $f;'),
      /Unknown attribute 'node-facet'/,
      'it cannot read what its schema does not define, and says so by name',
    );

    // Its own write still replicates, to the hub and on to the new peer.
    await oldDatabase.execute('insert $n isa graph-node, has node-id "c", has node-label "c", has owning-graph-id "g";');
    await sync(oldEngine);
    await sync(freshEngine);
    assert.deepEqual((await writer.nodesOf('g')).map((node) => node.nodeId).sort(), ['a', 'b', 'c']);

    // Upgrade: the same store under the new schema reads all of it, with no second pull.
    await oldDatabase.close?.();
    oldEngine = new SqliteEngine(join(dir, 'old.db'));
    ({ database: oldDatabase } = await openGraphStore({ engine: oldEngine }));
    const upgraded = new TypeDBLiteGraphRepository(oldDatabase);
    const nodes = await upgraded.nodesOf('g');
    assert.deepEqual(nodes.find((node) => node.nodeId === 'a'), {
      nodeId: 'a', graphId: 'g', label: 'a', facets: [{ name: 'status', value: 'accepted' }], revision: '1-abc',
    });
    assert.equal(nodes.find((node) => node.nodeId === 'c')?.revision, undefined);
    assert.deepEqual((await upgraded.edgesOf('g')).map((edge) => [edge.edgeId, edge.label]), [['a|extends|b', 'extends']]);

    await stream.close();
    await hub.close();
  });
});
