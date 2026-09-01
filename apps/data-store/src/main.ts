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
export async function runCli(argv: readonly string[]): Promise<number> {
  const tool = await createDataStoreTool();
  try {
    return await runOneShot(tool.runtime, argv);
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
