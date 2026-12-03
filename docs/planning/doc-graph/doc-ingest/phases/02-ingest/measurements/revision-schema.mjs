// Measurement 2 (Phase 02, from Phase 00): does the document schema take `doc-revision` on a store that already holds documents?
//
//   node docs/planning/doc-graph/doc-ingest/phases/02-ingest/measurements/revision-schema.mjs
//
// Needs the libraries built (`npm run build`). A scratch store in the OS temp directory; nothing else is changed.
//
// ADR-016 D12 adds an optional `doc-revision` attribute that `document` owns. The graph schema's equivalent was checked in Phase 00;
// this is the document store's own. A store written under the CURRENT schema is reopened under the schema with the new attribute and
// its `owns`, and four things are asked: does it open, are the old rows all still there, are the old documents read as having NO
// revision, and does a revision write on an old document and on a new one both work. It then asks whether the old documents are
// still found by full-text search, since `doc-body` and the index are what the whole store is for.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../../../../../../..', import.meta.url)));
const { openSchemaDatabase } = await import(pathToFileURL(join(ROOT, 'libs/node-host/out/index.js')).href);
const { SqliteEngine } = await import(pathToFileURL(join(ROOT, 'libs/runtime/out/index.js')).href);
const V1 = readFileSync(join(ROOT, 'libs/document-store/infrastructure/src/lib/document-store.schema.typeqlite'), 'utf8');

const V2 = V1.replace('attribute doc-tag, value string;', 'attribute doc-tag, value string;\n# @personal-data: none\nattribute doc-revision, value string;').replace(
  '    owns doc-tag;',
  '    owns doc-tag,\n    owns doc-revision;',
);
if (V2 === V1 || !V2.includes('owns doc-revision')) throw new Error('the schema text changed shape: update this script');

const dir = mkdtempSync(join(tmpdir(), 'revision-measure-'));
// The engine is built here, as the runtime module builds it, because full-text search is read off it.
const open = async (schema) => {
  const engine = new SqliteEngine(join(dir, 'doc.db'));
  const { database } = await openSchemaDatabase({ name: 'doc', engine }, schema);
  return { database, engine };
};
const insert = (id, title, body) => `insert $d isa document, has doc-id "${id}", has doc-title "${title}", has doc-kind "note", has doc-path "docs/${id}.md", has doc-facet "status:accepted", has doc-body "${body}";`;
const out = {};

let { database: db, engine } = await open(V1);
for (const n of [1, 2, 3]) await db.execute(insert(`m:old-${n}`, `Old ${n}`, `zeppelin number ${n}`));
out.writtenUnderV1 = (await db.query('match $d isa document, has doc-id $i; select $i;')).rows.length;
await db.close?.();

try {
  ({ database: db, engine } = await open(V2));
  out.reopenedUnderV2 = 'ok';
} catch (error) {
  out.reopenedUnderV2 = `FAILED: ${String(error.message).slice(0, 200)}`;
  console.log(JSON.stringify(out, null, 2));
  rmSync(dir, { recursive: true, force: true });
  process.exit(0);
}

const ids = async () => (await db.query('match $d isa document, has doc-id $i; select $i;')).rows.map((row) => row.i.raw).sort();
out.rowsKept = await ids();
out.oldFacetsKept = (await db.query('match $d isa document, has doc-facet $f; select $f;')).rows.length;
out.oldDocumentsWithARevision = (await db.query('match $d isa document, has doc-revision $r; select $r;')).rows.length;

await db.execute('match $d isa document, has doc-id "m:old-1"; update $d has doc-revision "1-aaa";');
await db.execute(`${insert('m:new-1', 'New 1', 'zeppelin number 4')}`.replace(/;$/, ', has doc-revision "1-bbb";'));
out.revisionsAfterWrites = (await db.query('match $d isa document, has doc-id $i, has doc-revision $r; select $i, $r;')).rows
  .map((row) => `${row.i.raw}=${row.r.raw}`)
  .sort();
out.stillWithoutARevision = (await ids()).filter((id) => !out.revisionsAfterWrites.some((entry) => entry.startsWith(`${id}=`)));

out.fullTextFindsOldAndNew = engine.changeLog.fullText.search('zeppelin', 50).map((hit) => hit.entityId).sort();

console.log(JSON.stringify(out, null, 2));
await db.close?.();
rmSync(dir, { recursive: true, force: true });
