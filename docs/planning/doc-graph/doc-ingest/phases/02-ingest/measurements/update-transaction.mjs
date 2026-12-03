// Measurement 1 (Phase 02, from Phase 00): is a document update one transaction?
//
//   node docs/planning/doc-graph/doc-ingest/phases/02-ingest/measurements/update-transaction.mjs
//
// Needs the libraries built (`npm run build`). It uses a scratch store in the OS temp directory and changes nothing else.
//
// The write `document.update` will make is "replace this document's content": delete the document's row and insert it again with
// the new content. Done as two statements outside a transaction, a failure between them leaves the document missing. Done inside
// one `TypeDBLiteDatabase.transaction`, it must leave the document at its OLD content on a failure and at its NEW content on a
// commit, and never missing or half written. Three cases: (1) a thrown error before the commit, (2) a commit, (3) the process
// KILLED (SIGKILL) between the delete and the insert, which is the case that matters, since an exception can be caught and a
// kill cannot. The control, with no transaction, shows the same kill loses the document.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../../../../../../..', import.meta.url)));
const { openSchemaDatabase } = await import(pathToFileURL(join(ROOT, 'libs/node-host/out/index.js')).href);
const SCHEMA = readFileSync(join(ROOT, 'libs/document-store/infrastructure/src/lib/document-store.schema.typeqlite'), 'utf8');
const ID = 'm:doc-1';

const open = async (dir) => (await openSchemaDatabase({ name: 'doc', storagePath: dir }, SCHEMA)).database;

const insertOf = (title, body, facets) => `
  insert $d isa document, has doc-id "${ID}", has doc-title "${title}", has doc-kind "note", has doc-path "docs/x.md",
    ${facets.map((facet) => `has doc-facet "${facet}",`).join(' ')} has doc-body "${body}";`;
const deleteOf = `match $d isa document, has doc-id "${ID}"; delete $d;`;

/** What is stored for the document: how many rows, and the title, body and facets of the row. */
async function stored(db) {
  const docs = await db.query(`match $d isa document, has doc-id "${ID}", has doc-title $t, has doc-body $b; select $t, $b;`);
  const facets = await db.query(`match $d isa document, has doc-id "${ID}", has doc-facet $f; select $f;`);
  return { documents: docs.rows.length, title: docs.rows[0]?.t?.raw ?? null, facets: facets.rows.map((row) => row.f.raw).sort() };
}

// Child mode: do the update's two statements, then die between them.
if (process.argv[2] === 'child') {
  const [, , , dir, mode] = process.argv;
  const db = await open(dir);
  const work = async (execute) => {
    await execute(deleteOf);
    process.kill(process.pid, 'SIGKILL'); // between the delete and the insert
    await execute(insertOf('New', 'new body', ['status:accepted', 'owner:two']));
  };
  if (mode === 'transaction') await db.transaction(async (tx) => work((q) => tx.execute(q)));
  else await work((q) => db.execute(q));
  process.exit(0);
}

const fresh = async () => {
  const dir = mkdtempSync(join(tmpdir(), 'update-measure-'));
  const db = await open(dir);
  await db.execute(insertOf('Old', 'old body', ['status:draft']));
  return { dir, db };
};

const results = {};

{ // 1. a thrown error before the commit
  const { dir, db } = await fresh();
  try {
    await db.transaction(async (tx) => {
      await tx.execute(deleteOf);
      await tx.execute(insertOf('New', 'new body', ['status:accepted']));
      throw new Error('fails before the commit');
    });
  } catch (error) {
    results.thrownBeforeCommit = { error: error.message, stored: await stored(db) };
  }
  rmSync(dir, { recursive: true, force: true });
}

{ // 2. a commit
  const { dir, db } = await fresh();
  await db.transaction(async (tx) => {
    await tx.execute(deleteOf);
    await tx.execute(insertOf('New', 'new body', ['status:accepted', 'owner:two']));
  });
  results.committed = await stored(db);
  rmSync(dir, { recursive: true, force: true });
}

for (const mode of ['transaction', 'control-no-transaction']) { // 3. killed between the delete and the insert
  const { dir, db } = await fresh();
  await db.close?.();
  const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'child', dir, mode === 'transaction' ? 'transaction' : 'none'], { encoding: 'utf8' });
  const reopened = await open(dir);
  results[`killed (${mode})`] = { signal: child.signal, stored: await stored(reopened) };
  rmSync(dir, { recursive: true, force: true });
}

console.log(JSON.stringify(results, null, 2));
