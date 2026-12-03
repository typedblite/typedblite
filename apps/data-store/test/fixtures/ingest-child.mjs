// The process the kill test kills. It runs `documentation.ingest docs` once, in-process, over the project it is given, and says when
// it is about to start so the parent can time a SIGKILL against the writes.
//
//   node ingest-child.mjs <project root> <real|naive|ghost> <milliseconds to linger between a delete and its insert> [graph linger]
//
// With a graph linger above zero, every write to the graph store pauses that long after it, and the first one prints `graph`, so the
// parent can aim a SIGKILL into the graph phase (Phase 03) the way the linger above aims it into the document phase. `ghost` is the
// graph's "checked to fail": the shipped repository with `deleteNode` put back to what it was before the cascade (the node row only,
// leaving its edges stored and wired to nothing), so a test that looks for such an edge can be shown to find one.
//
// The linger widens the window between an update's delete and its insert, in BOTH modes, so a kill lands inside it often enough for
// a test to be reliable. `real` keeps the shipped update (one transaction) and lingers inside it. `naive` replaces the update with
// delete-then-insert as two statements outside a transaction, which is what the transaction exists to prevent.
import { setTimeout as sleep } from 'node:timers/promises';

const [, , root, mode, lingerArg] = process.argv;
const linger = Number(lingerArg ?? 0);
const graphLinger = Number(process.argv[5] ?? 0);
const app = new URL('../../out/', import.meta.url);

const { createDataStoreTool } = await import(new URL('app/data-store-tool.js', app));
const { TypeDBLiteDocumentRepository } = await import('@typedblite/document-store-infrastructure');
const { TypeDBLiteDatabase } = await import('@typedblite/node-host');
const { normalised, documentRevision } = await import('@typedblite/document-store-domain');

const { TypeDBLiteGraphRepository } = await import('@typedblite/graph-store-infrastructure');

if (mode === 'ghost') {
  TypeDBLiteGraphRepository.prototype.deleteNode = async function (nodeId) {
    await this.database.execute(`match $n isa graph-node, has node-id "${nodeId}"; delete $n;`);
  };
}
if (graphLinger > 0) {
  let announced = false;
  for (const method of ['createGraph', 'addNode', 'updateNode', 'connect', 'deleteEdge', 'deleteNode']) {
    const original = TypeDBLiteGraphRepository.prototype[method];
    TypeDBLiteGraphRepository.prototype[method] = async function (...args) {
      if (!announced) {
        announced = true;
        process.stdout.write('graph\n');
      }
      const result = await original.apply(this, args);
      await sleep(graphLinger);
      return result;
    };
  }
}

const isDelete = (statement) => /\bdelete \$d\b/.test(String(statement));

if (mode === 'real' || mode === 'ghost') {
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
