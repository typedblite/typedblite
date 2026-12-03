// Measurement 4 (Phase 03): does a graph store written BEFORE this phase open under the new schema, keep its rows, and take facets,
// a label and a revision on old rows and on new ones?
//
//   node docs/planning/doc-graph/doc-ingest/phases/03-graph/measurements/graph-schema.mjs
//
// Needs the libraries built (`npm run build`). A scratch store in the OS temp directory. Phase 00 checked this on a stand-in schema;
// this runs on the real schema file's text (see schemas.mjs).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const { NEW, OLD, ROOT } = await import('./schemas.mjs');
const { openSchemaDatabase } = await import(pathToFileURL(join(ROOT, 'libs/node-host/out/index.js')).href);
const dir = mkdtempSync(join(tmpdir(), 'graph-schema-measure-'));
const open = async (schema) => (await openSchemaDatabase({ name: 'graph', storagePath: dir }, schema)).database;
const rows = async (db, text) => (await db.query(text)).rows;
const out = { oldSchemaLacksTheAttributes: !/node-facet|node-revision|edge-label/.test(OLD), newSchemaHasThem: /node-facet/.test(NEW) && /node-revision/.test(NEW) && /edge-label/.test(NEW) };

let db = await open(OLD);
await db.execute('insert $g isa graph, has graph-id "g", has graph-name "G";');
for (const id of ['a', 'b']) await db.execute(`insert $n isa graph-node, has node-id "${id}", has node-label "${id}", has owning-graph-id "g";`);
await db.execute('match $s isa graph-node, has node-id "a"; $t isa graph-node, has node-id "b"; insert $e isa graph-edge, links (source: $s, target: $t), has edge-id "a|links-to|b";');
await db.close?.();

try {
  db = await open(NEW);
  out.reopenedUnderNew = 'ok';
} catch (error) {
  out.reopenedUnderNew = `FAILED: ${String(error.message).slice(0, 200)}`;
  console.log(JSON.stringify(out, null, 2));
  rmSync(dir, { recursive: true, force: true });
  process.exit(0);
}
out.rowsKept = {
  graphs: (await rows(db, 'match $g isa graph; select $g;')).length,
  nodes: (await rows(db, 'match $n isa graph-node, has node-id $i; select $i;')).map((row) => row.i.raw).sort(),
  edges: (await rows(db, 'match $e isa graph-edge, has edge-id $i; select $i;')).map((row) => row.i.raw),
};
out.oldNodesWithAFacetOrRevision = (await rows(db, 'match $n isa graph-node, has node-facet $f; select $f;')).length + (await rows(db, 'match $n isa graph-node, has node-revision $r; select $r;')).length;
out.oldEdgesWithALabel = (await rows(db, 'match $e isa graph-edge, has edge-label $l; select $l;')).length;

await db.execute('match $n isa graph-node, has node-id "a"; insert $n has node-facet "status:accepted", has node-revision "1-aaa";');
await db.execute('match $e isa graph-edge, has edge-id "a|links-to|b"; insert $e has edge-label "links-to";');
await db.execute('insert $n isa graph-node, has node-id "c", has node-label "c", has owning-graph-id "g", has node-facet "kind:adr", has node-revision "1-ccc";');
await db.execute('match $s isa graph-node, has node-id "b"; $t isa graph-node, has node-id "c"; insert $e isa graph-edge, links (source: $s, target: $t), has edge-id "b|extends|c", has edge-label "extends";');
out.afterWrites = {
  revisions: (await rows(db, 'match $n isa graph-node, has node-id $i, has node-revision $r; select $i, $r;')).map((row) => `${row.i.raw}=${row.r.raw}`).sort(),
  labels: (await rows(db, 'match $e isa graph-edge, has edge-id $i, has edge-label $l; select $i, $l;')).map((row) => `${row.i.raw}=${row.l.raw}`).sort(),
  nodeWithoutRevision: (await rows(db, 'match $n isa graph-node, has node-id $i; not { $n has node-revision $r; }; select $i;')).map((row) => row.i.raw),
};

console.log(JSON.stringify(out, null, 2));
await db.close?.();
rmSync(dir, { recursive: true, force: true });
