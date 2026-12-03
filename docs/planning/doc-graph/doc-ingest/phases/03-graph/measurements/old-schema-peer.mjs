// Measurement 3 (Phase 03): what does a peer that has NOT applied the new graph schema do with a replicated node that carries
// `node-facet` and `node-revision`, and an edge that carries `edge-label`?   (ADR-016 left this unchecked.)
//
//   node docs/planning/doc-graph/doc-ingest/phases/03-graph/measurements/old-schema-peer.mjs
//
// Needs the libraries built (`npm run build`). Three stores in the OS temp directory: a hub and a peer `new` on the NEW schema, and a
// peer `old` on the CURRENT one. `new` writes two nodes with facets and revisions and a labelled edge; the hub relays; `old` pulls.
// Asked: does the pull throw, what does `old` hold, do its own writes still replicate to the hub and on to `new`, and what does it
// hold after it reopens under the new schema and pulls again?
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../../../../../../..', import.meta.url)));
const href = (path) => pathToFileURL(join(ROOT, path)).href;
const { openSchemaDatabase } = await import(href('libs/node-host/out/index.js'));
const { SqliteEngine, serveChangeStream, TypeDBLiteReplicator } = await import(href('libs/runtime/out/index.js'));
const { NEW: V2, OLD: V1 } = await import('./schemas.mjs');

const dir = mkdtempSync(join(tmpdir(), 'peer-measure-'));
const open = async (file, schema) => {
  const engine = new SqliteEngine(join(dir, file));
  const { database } = await openSchemaDatabase({ name: file, engine }, schema);
  return { engine, database };
};
const rows = async (database, text) => (await database.query(text)).rows;
const summary = async (database) => ({
  nodes: (await rows(database, 'match $n isa graph-node, has node-id $i; select $i;')).map((row) => row.i.raw).sort(),
  edges: (await rows(database, 'match $e isa graph-edge, has edge-id $i; select $i;')).map((row) => row.i.raw).sort(),
  // Reading a type the store's schema does not define is itself a question: does it answer or refuse?
  facets: await rows(database, 'match $n isa graph-node, has node-facet $f; select $f;').then((r) => r.map((row) => row.f.raw).sort()).catch((error) => `refused: ${String(error.message).slice(0, 90)}`),
  revisions: await rows(database, 'match $n isa graph-node, has node-revision $r; select $r;').then((r) => r.map((row) => row.r.raw).sort()).catch((error) => `refused: ${String(error.message).slice(0, 90)}`),
  labels: await rows(database, 'match $e isa graph-edge, has edge-label $l; select $l;').then((r) => r.map((row) => row.l.raw).sort()).catch((error) => `refused: ${String(error.message).slice(0, 90)}`),
});

const hub = await open('hub.db', V2);
const stream = serveChangeStream(hub.engine.changeLog, { pollMs: 40 });
const url = `http://127.0.0.1:${await stream.port}`;
const fresh = await open('new.db', V2);
let old = await open('old.db', V1);
const sync = (peer) => new TypeDBLiteReplicator(peer.engine.changeLog, url, 60).replicateOnce({ direction: 'duplex', timeoutMs: 8000 });
const out = {};

await fresh.database.execute('insert $g isa graph, has graph-id "g", has graph-name "G";');
for (const id of ['a', 'b']) await fresh.database.execute(`insert $n isa graph-node, has node-id "${id}", has node-label "${id}", has owning-graph-id "g", has node-facet "status:accepted", has node-facet "kind:adr", has node-revision "1-abc";`);
await fresh.database.execute('match $s isa graph-node, has node-id "a"; $t isa graph-node, has node-id "b"; insert $e isa graph-edge, links (source: $s, target: $t), has edge-id "a|extends|b", has edge-label "extends";');
out.newHasWritten = await summary(fresh.database);

await sync(fresh);
out.hubAfterPush = await summary(hub.database);

try {
  out.oldPull = await sync(old);
} catch (error) {
  out.oldPull = `THREW: ${String(error.message).slice(0, 200)}`;
}
out.oldHolds = await summary(old.database);

// Does the old peer's own write still replicate, to the hub and on to the new peer?
try {
  await old.database.execute('insert $n isa graph-node, has node-id "c", has node-label "c", has owning-graph-id "g";');
  await sync(old);
  await sync(fresh);
  out.hubAfterOldWrites = (await summary(hub.database)).nodes;
  out.newSeesOldsNode = (await summary(fresh.database)).nodes;
} catch (error) {
  out.oldWriteReplication = `THREW: ${String(error.message).slice(0, 200)}`;
}

// Reopen the old peer under the new schema and pull again.
await old.database.close?.();
old = await open('old.db', V2);
try {
  out.oldAfterReopenPull = await sync(old);
} catch (error) {
  out.oldAfterReopenPull = `THREW: ${String(error.message).slice(0, 200)}`;
}
out.oldHoldsAfterReopen = await summary(old.database);

console.log(JSON.stringify(out, null, 2));
await stream.close();
rmSync(dir, { recursive: true, force: true });
process.exit(0);
