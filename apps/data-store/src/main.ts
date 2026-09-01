import 'reflect-metadata';
import { runOneShot } from '@lean-agile-os/cqrs-tool-runtime';
import { WorkspaceError } from '@lean-agile-os/workspace';

import { createDataStoreTool } from './app/data-store-tool';

/**
 * `data-store` — the DataStore product root
 * ([ADR-025](../../../../docs/architecture/adr-025-the-datastore-composition-root.md)).
 *
 * One binary over `document-store` and `graph-store`. Operations keep the names their contexts gave
 * them, so `data-store document.search` is `document-store`'s own `document.search` — the root
 * translates nothing.
 */
/**
 * 🔴 **`--cli` is stripped, because the npm script passes it.**
 *
 * `runOneShot` takes the **first** argument as the operation name and rejects anything starting
 * with `-`, so `npm run data-store -- <operation>` — which expands to `main.js --cli <operation>` — failed with
 * `INVALID_ARGUMENTS: An operation is required` and exit 2. The operation was right there, one
 * position further along.
 *
 * `scm` has always filtered it (`argv.filter((a) => a !== '--cli')`) because it has four transports
 * and needs the flag to choose one. This app has **one** transport, so the flag carries no meaning
 * here — but the script still passes it, and an argument that means nothing must be ignored rather
 * than mistaken for an operation.
 *
 * Found on 2026-09-01 while writing [`docs/apps/data-store/README.md`], by running the command that page documents.
 */
const withoutModeFlags = (argv: readonly string[]): readonly string[] =>
  argv.filter((argument) => argument !== '--cli');

export async function runCli(argv: readonly string[]): Promise<number> {
  const tool = await createDataStoreTool();
  try {
    return await runOneShot(tool.runtime, withoutModeFlags(argv));
  } finally {
    // 🔴 Both stores. `.mvp/document-store/` and `.mvp/graph-store/` are separate SQLite files with
    // separate locks; a partial close leaves one behind and the next invocation fails on a store it
    // never opened.
    await tool.close();
  }
}

/**
 * 🔴 An explicit async entry, not `void promise.then().catch()`.
 *
 * `mvp`'s first version used the chain the other apps use, and a rejection inside it vanished: the
 * process exited 1 with **zero bytes on stdout and stderr**, which is the least debuggable failure
 * a CLI can have. Rethrowing inside a `.catch` produces a second rejected promise, and whether
 * anything reports it depends on Node's unhandled-rejection handling and on the process not exiting
 * first. Awaiting and printing removes the question.
 */
async function main(): Promise<void> {
  try {
    process.exitCode = await runCli(process.argv.slice(2));
  } catch (error) {
    if (error instanceof WorkspaceError) {
      process.stderr.write(`${error.message}\n`);
    } else {
      process.stderr.write(
        `data-store failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
      );
    }
    process.exitCode = 1;
  }
}

if (require.main === module) void main();
