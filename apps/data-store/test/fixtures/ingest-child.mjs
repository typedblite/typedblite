// The process the kill test kills. It runs `documentation.ingest docs` once, in-process, over the project it is given, and says when
// it is about to start so the parent can time a SIGKILL against the writes.
//
//   node ingest-child.mjs <project root> <real|naive> <milliseconds to linger between a delete and its insert>
//
// The linger widens the window between an update's delete and its insert, in BOTH modes, so a kill lands inside it often enough for
// a test to be reliable. `real` keeps the shipped update (one transaction) and lingers inside it. `naive` replaces the update with
// delete-then-insert as two statements outside a transaction, which is what the transaction exists to prevent.
import { setTimeout as sleep } from 'node:timers/promises';

const [, , root, mode, lingerArg] = process.argv;
const linger = Number(lingerArg ?? 0);
const app = new URL('../../out/', import.meta.url);

const { createDataStoreTool } = await import(new URL('app/data-store-tool.js', app));
const { TypeDBLiteDocumentRepository } = await import('@typedblite/document-store-infrastructure');
const { TypeDBLiteDatabase } = await import('@typedblite/node-host');
const { normalised, documentRevision } = await import('@typedblite/document-store-domain');

const isDelete = (statement) => /\bdelete \$d\b/.test(String(statement));

if (mode === 'real') {
  // The shipped repository, with a pause after any delete it runs: inside a transaction, or outside one if it ever stopped using one.
  const execute = TypeDBLiteDatabase.prototype.execute;
  TypeDBLiteDatabase.prototype.execute = async function (statement, ...rest) {
    const result = await execute.call(this, statement, ...rest);
    if (isDelete(statement)) await sleep(linger);
    return result;
  };
  const transaction = TypeDBLiteDatabase.prototype.transaction;
  TypeDBLiteDatabase.prototype.transaction = function (work) {
    return transaction.call(this, (tx) =>
      work(
        new Proxy(tx, {
          get(target, key) {
            if (key === 'execute') {
              return async (statement, ...rest) => {
                const result = await target.execute(statement, ...rest);
                if (isDelete(statement)) await sleep(linger);
                return result;
              };
            }
            const value = target[key];
            return typeof value === 'function' ? value.bind(target) : value;
          },
        }),
      ),
    );
  };
} else if (mode === 'naive') {
  TypeDBLiteDocumentRepository.prototype.update = async function (document) {
    const clean = normalised(document);
    const current = await this.get(clean.documentId);
    const revision = documentRevision(clean, current?.revision);
    await this.database.execute(`match $d isa document, has doc-id "${clean.documentId}"; delete $d;`);
    await sleep(linger);
    await this.database.execute(this.insertQuery(clean, revision));
    return { changed: true, revision };
  };
} else {
  throw new Error(`unknown mode ${mode}`);
}

const tool = await createDataStoreTool({ cwd: root });
process.stdout.write('ready\n');
const started = Date.now();
const envelope = await tool.runtime.dispatch('documentation.ingest', { path: 'docs' });
process.stdout.write(`done ${envelope.exitCode} ${Date.now() - started}\n`);
await tool.close();
