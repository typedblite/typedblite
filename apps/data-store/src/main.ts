#!/usr/bin/env node
import 'reflect-metadata';
import { realpathSync } from 'node:fs';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Logger, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { runOneShot } from '@devx-micro/app-cli';
import { runInteractiveRepl } from '@devx-micro/app-repl';
import { runJsonLinesDriver } from '@devx-micro/app-sidecar';

import { AppModule } from './app/app.module.js';
import {
  createDataStoreTool,
  resolveRoot,
  runtimeOptionsFor,
  type CreateDataStoreToolOptions,
} from './app/data-store-tool.js';
import { markerFor, WorkspaceError } from './app/project-marker.js';

/**
 * `data-store` — the DataStore product root
 * (lean-agile-os ADR-025).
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
    // 🔴 Both stores. `<marker>/document-store/` and `<marker>/graph-store/` are separate SQLite files with
    // separate locks; a partial close leaves one behind and the next invocation fails on a store it
    // never opened.
    await tool.close();
  }
}

export async function runRepl(
  input: Readable = process.stdin,
  output: Writable = process.stdout,
  options?: CreateDataStoreToolOptions,
): Promise<void> {
  const tool = await createDataStoreTool(options);
  try {
    await runInteractiveRepl(tool.runtime, input, output);
  } finally {
    await tool.close();
  }
}

/** stdin/stdout newline-delimited-JSON sidecar transport. */
export async function runSidecar(
  input: Readable = process.stdin,
  output: Writable = process.stdout,
  options?: CreateDataStoreToolOptions,
): Promise<void> {
  const tool = await createDataStoreTool(options);
  try {
    await runJsonLinesDriver(tool.runtime, input, output);
  } finally {
    await tool.close();
  }
}

export async function runApi(
  options?: CreateDataStoreToolOptions,
): Promise<INestApplication> {
  const marker = markerFor(options?.markerDirectory);
  const root = await resolveRoot(options, marker);
  const app = await NestFactory.create(
    await AppModule.forWorkspace(runtimeOptionsFor(root, marker), root, marker),
  );
  app.setGlobalPrefix('api');
  const requestedPort = process.env['DATA_STORE_PORT'] || 3400;
  await app.listen(requestedPort);
  const address = app.getHttpServer().address();
  const port =
    typeof address === 'object' && address ? address.port : requestedPort;
  Logger.log(`data-store is serving on: http://localhost:${port}/api/data-store/help`);
  return app;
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
/* v8 ignore start -- @preserve
 * 🔴 From here down is reachable only when this file **is** the process entry point: `main` is
 * called by nothing else, and the dispatch below runs behind `isEntryPoint()`. Under any
 * runner this file is imported, so none of it executes. `test/binary.test.mts` spawns the built
 * binary and covers these paths for real.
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

const guarded = <T>(started: Promise<T>): Promise<T | void> =>
  started.catch((error: unknown) => {
    if (error instanceof WorkspaceError) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
      return;
    }
    throw error;
  });

/**
 * 🔴 **An unrecognised mode flag is an error, not a fall-through.**
 *
 * `scm` and `skills` dispatch with an `if/else` chain ending in `else runApi()`, so **any**
 * unrecognised flag boots a web server — `--driver`, which the shared help text advertised until
 * 2026-09-01, and `--sidcar`, and anything else mistyped. Starting a long-lived server because a
 * flag was misspelled is the least guessable failure a CLI can have, and it is silent: the process
 * does not exit, so a script waits forever.
 *
 * Here, no argv boots the API and a `--flag` that is not a known mode is refused by name.
 */
const MODES = ['--repl', '--sidecar', '--cli', '--help', '-h'] as const;

/**
 * The ES-module form of `require.main === module`: this file is the one Node was asked to run. The
 * path is resolved through symlinks because npm's `bin` links point at `out/main.js` from elsewhere.
 */
function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  const argv = process.argv.slice(2);
  // Only the first argument can be a mode. Everything after it belongs to the operation.
  const first = argv[0];
  const unknownMode =
    first?.startsWith('--') && !MODES.includes(first as (typeof MODES)[number])
      ? first
      : undefined;

  if (unknownMode) {
    process.stderr.write(
      `data-store: unknown mode '${unknownMode}'. Modes are ${MODES.slice(0, 3).join(', ')}, or none for the HTTP API.\n`,
    );
    process.exitCode = 2;
  } else if (argv.includes('--repl')) void guarded(runRepl());
  else if (argv.includes('--sidecar')) void guarded(runSidecar());
  else if (argv.length === 0) void guarded(runApi());
  else void main();
}
/* v8 ignore stop */
