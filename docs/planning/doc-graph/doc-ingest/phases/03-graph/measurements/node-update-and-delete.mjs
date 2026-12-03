// Measurements 1 and 2 (Phase 03): is a node update in place safe, and what does deleting a node leave behind?
//
//   node docs/planning/doc-graph/doc-ingest/phases/03-graph/measurements/node-update-and-delete.mjs
//
// Needs the libraries built (`npm run build`). Scratch stores in the OS temp directory; nothing else is changed.
//
// The graph schema is the real file with the three new attributes and their `owns` added (ADR-016 D8). Then:
//   1. A node with one edge pointing AT it and one FROM it is updated in place (label, facets, revision) inside one
//      transaction. Both edges must survive; a throw before the commit must leave the node as it was; a SIGKILL in the middle of
//      the transaction must too.
//   2. A node is deleted the way `graph.node.delete` does today. Is the edge row still stored (read by its own id), and does a
//      relation delete over the node's role remove it?
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../../../../../../..', import.meta.url)));
const { openSchemaDatabase } = await import(pathToFileURL(join(ROOT, 'libs/node-host/out/index.js')).href);
const { NEW: V2, OLD: V1 } = await import('./schemas.mjs');

const open = async (dir) => (await openSchemaDatabase({ name: 'graph', storagePath: dir }, V2)).database;
const q = (db, text) => db.query(text).then((result) => result.rows);

async function seed(db) {
  await db.execute('insert $g isa graph, has graph-id "g", has graph-name "G";');
  for (const id of ['a', 'b', 'c']) await db.execute(`insert $n isa graph-node, has node-id "${id}", has node-label "${id.toUpperCase()}", has owning-graph-id "g", has node-facet "status:draft", has node-revision "1-old";`);
  // a -> b (INTO b) and b -> c (OUT of b).
  for (const [from, to] of [['a', 'b'], ['b', 'c']]) {
    await db.execute(`match $s isa graph-node, has node-id "${from}"; $t isa graph-node, has node-id "${to}"; insert $e isa graph-edge, links (source: $s, target: $t), has edge-id "${from}|links-to|${to}", has edge-label "links-to";`);
  }
}

/** What is stored for node b: its label, facets, revision, and the edges that touch it. */
async function state(db) {
  const label = (await q(db, 'match $n isa graph-node, has node-id "b", has node-label $l; select $l;')).map((row) => row.l.raw);
  const facets = (await q(db, 'match $n isa graph-node, has node-id "b", has node-facet $f; select $f;')).map((row) => row.f.raw).sort();
  const revision = (await q(db, 'match $n isa graph-node, has node-id "b", has node-revision $r; select $r;')).map((row) => row.r.raw);
  const edges = (await q(db, 'match $e isa graph-edge, has edge-id $i; select $i;')).map((row) => row.i.raw).sort();
  const wired = (await q(db, 'match $s isa graph-node, has node-id $a; $t isa graph-node, has node-id $b; $e isa graph-edge, links (source: $s, target: $t), has edge-id $i; select $i;')).map((row) => row.i.raw).sort();
  return { nodes: label.length, label: label[0] ?? null, facets, revision: revision[0] ?? null, edgesStored: edges, edgesWithBothEnds: wired };
}

/** The in-place update: drop the old facets and revision, set the new ones, rename. No node is deleted. */
const updateStatements = [
  'match $n isa graph-node, has node-id "b", has node-facet $f; delete has $f of $n;',
  'match $n isa graph-node, has node-id "b", has node-revision $r; delete has $r of $n;',
  'match $n isa graph-node, has node-id "b", has node-label $l; delete has $l of $n;',
  'match $n isa graph-node, has node-id "b"; insert $n has node-label "B2", has node-facet "status:accepted", has node-facet "owner:two", has node-revision "2-new";',
];

if (process.argv[2] === 'child') {
  const [, , , dir, mode] = process.argv;
  const db = await open(dir);
  const work = async (execute) => {
    await execute(updateStatements[0]);
    await execute(updateStatements[1]);
    process.kill(process.pid, 'SIGKILL'); // after the first two statements, before the rest
    await execute(updateStatements[2]);
    await execute(updateStatements[3]);
  };
  if (mode === 'transaction') await db.transaction(async (tx) => work((query) => tx.execute(query)));
  else await work((query) => db.execute(query));
  process.exit(0);
}

const fresh = async () => {
  const dir = mkdtempSync(join(tmpdir(), 'graph-measure-'));
  const db = await open(dir);
  await seed(db);
  return { dir, db };
};

const out = {};

{ // 1a. committed
  const { dir, db } = await fresh();
  out.before = await state(db);
  await db.transaction(async (tx) => { for (const statement of updateStatements) await tx.execute(statement); });
  out.committed = await state(db);
  rmSync(dir, { recursive: true, force: true });
}
{ // 1b. a throw before the commit
  const { dir, db } = await fresh();
  try {
    await db.transaction(async (tx) => { for (const statement of updateStatements) await tx.execute(statement); throw new Error('boom'); });
  } catch { /* expected */ }
  out.thrown = await state(db);
  rmSync(dir, { recursive: true, force: true });
}
for (const mode of ['transaction', 'naive']) { // 1c. SIGKILL in the middle
  const { dir, db } = await fresh();
  await db.close?.();
  spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'child', dir, mode], { stdio: 'ignore' });
  out[`killed_${mode}`] = await state(await open(dir));
  rmSync(dir, { recursive: true, force: true });
}
{ // 2. delete the node the way graph.node.delete does today
  const { dir, db } = await fresh();
  await db.execute('match $n isa graph-node, has node-id "b"; delete $n;');
  const after = await state(db);
  out.afterPlainDelete = { nodeRows: after.nodes, edgeRowsStored: after.edgesStored, edgesWithBothEnds: after.edgesWithBothEnds };
  out.edgeReadByItsOwnIdAfterPlainDelete = (await q(db, 'match $e isa graph-edge, has edge-id "a|links-to|b"; select $e;')).length;
  // The same, with the edges matched through the node's role first.
  await db.execute('match $n isa graph-node, has node-id "c"; $e isa graph-edge, links (target: $n); delete $e;');
  out.afterEdgeDeleteIntoC = (await q(db, 'match $e isa graph-edge, has edge-id $i; select $i;')).map((row) => row.i.raw).sort();
  rmSync(dir, { recursive: true, force: true });
}
{ // 2b. cascade: delete the touching edges (both roles) and then the node, in one transaction
  const { dir, db } = await fresh();
  await db.transaction(async (tx) => {
    await tx.execute('match $n isa graph-node, has node-id "b"; $e isa graph-edge, links (source: $n); delete $e;');
    await tx.execute('match $n isa graph-node, has node-id "b"; $e isa graph-edge, links (target: $n); delete $e;');
    await tx.execute('match $n isa graph-node, has node-id "b"; delete $n;');
  });
  const after = await state(db);
  out.afterCascade = { nodeRows: after.nodes, edgeRowsStored: after.edgesStored };
  rmSync(dir, { recursive: true, force: true });
}

console.log(JSON.stringify(out, null, 2));
