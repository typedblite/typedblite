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
  resolveProject,
  runtimeOptionsFor,
  type CreateDataStoreToolOptions,
  EngineChoiceError,
} from './app/data-store-tool.js';
import { runInit } from './app/init.js';
import { runMcpStdio, type McpTier } from './app/mcp.js';
import { runStatus } from './app/status.js';
import { markerFor, WorkspaceError } from './app/project-marker.js';

/**
 * `data-store` — the DataStore product root.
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
 * An app with several transports needs the flag to choose one. This app picks its transport from
 * the first argument, so the flag carries no meaning here — but the script still passes it, and an argument that means nothing must be ignored rather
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

/**
 * MCP over stdio: each operation is a tool. Read-only unless `tier` is `'write'`, which is `--mcp --mcp-write`
 * on the command line.
 */
export async function runMcp(
  input: Readable = process.stdin,
  output: Writable = process.stdout,
  options?: CreateDataStoreToolOptions & { readonly tier?: McpTier },
): Promise<void> {
  const tool = await createDataStoreTool(options);
  try {
    await runMcpStdio(
      { runtime: tool.runtime, operations: tool.operations, tier: options?.tier ?? 'read' },
      input,
      output,
    );
  } finally {
    await tool.close();
  }
}

export async function runApi(
  options?: CreateDataStoreToolOptions,
): Promise<INestApplication> {
  const marker = markerFor(options?.markerDirectory);
  const project = await resolveProject(options, marker);
  const root = project?.root;
  const app = await NestFactory.create(
    await AppModule.forWorkspace(runtimeOptionsFor(project, marker), root, marker),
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
 * The first version used that chain, and a rejection inside it vanished: the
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
    if (error instanceof WorkspaceError || error instanceof EngineChoiceError) {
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
    if (error instanceof WorkspaceError || error instanceof EngineChoiceError) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
      return;
    }
    throw error;
  });

/**
 * 🔴 **An unrecognised mode flag is an error, not a fall-through.**
 *
 * A dispatch written as an `if/else` chain ending in `else runApi()` boots a web server for **any**
 * unrecognised flag — `--driver`, which the shared help text advertised until
 * 2026-09-01, and `--sidcar`, and anything else mistyped. Starting a long-lived server because a
 * flag was misspelled is the least guessable failure a CLI can have, and it is silent: the process
 * does not exit, so a script waits forever.
 *
 * Here, no argv boots the API and a `--flag` that is not a known mode is refused by name.
 */
const MODES = ['--repl', '--sidecar', '--mcp', '--mcp-write', '--cli', '--help', '-h'] as const;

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
  // 🔴 `--root <directory>` is `DATA_STORE_ROOT` for a long-lived mode, and only for one: a client that starts the sidecar (the editor) cannot
  // set the working directory or the environment of the process it starts, only its arguments. After a mode flag the flag is the client's,
  // anywhere else it is left to the operation, whose own flags are not this file's to take.
  if (MODES.includes(argv[0] as (typeof MODES)[number]) && ['--sidecar', '--mcp', '--repl'].includes(argv[0] as string)) {
    const at = argv.indexOf('--root');
    const root = at >= 0 ? argv[at + 1] : undefined;
    if (at >= 0) {
      if (!root || root.startsWith('--')) {
        process.stderr.write('data-store: --root needs a directory.\n');
        process.exit(2);
      }
      process.env['DATA_STORE_ROOT'] = root;
      argv.splice(at, 2);
    }
    // `--engine <name>` is `DATA_STORE_ENGINE`, for the same reason: `typedb` keeps the stores on a TypeDB server.
    const engineAt = argv.indexOf('--engine');
    if (engineAt >= 0) {
      const engine = argv[engineAt + 1];
      if (!engine || engine.startsWith('--')) {
        process.stderr.write('data-store: --engine needs a name: typedblite or typedb.\n');
        process.exit(2);
      }
      process.env['DATA_STORE_ENGINE'] = engine;
      argv.splice(engineAt, 2);
    }
  }
  // Only the first argument can be a mode. Everything after it belongs to the operation.
  const first = argv[0];
  const unknownMode =
    first?.startsWith('--') && !MODES.includes(first as (typeof MODES)[number])
      ? first
      : undefined;

  if (unknownMode) {
    process.stderr.write(
      `data-store: unknown mode '${unknownMode}'. Modes are --repl, --sidecar, --mcp, or none for the HTTP API. Other commands are init and status\n`,
    );
    process.exitCode = 2;
  } else if (first === 'status') {
    // 🔴 Not an operation, for init's reason and one more: it reports filesystem paths, which an HTTP or MCP caller
    // has no business reading.
    void runStatus(argv.slice(1), process.stdout, process.stderr, process.env['DATA_STORE_MARKER_DIR'] || undefined).then(
      (code) => {
        process.exitCode = code;
      },
      (error: unknown) => {
        process.stderr.write(`data-store failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
        process.exitCode = 1;
      },
    );
  } else if (first === 'init') {
    // 🔴 Not an operation: operations are reachable over HTTP, the sidecar and MCP, and an `init` there would
    // let a caller create a project in any directory it names. Only the command line may.
    void runInit(argv.slice(1), process.stdout, process.stderr, process.env['DATA_STORE_MARKER_DIR'] || undefined).then(
      (code) => {
        process.exitCode = code;
      },
      (error: unknown) => {
        process.stderr.write(`data-store failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
        process.exitCode = 1;
      },
    );
  } else if (argv.includes('--mcp-write') && !argv.includes('--mcp')) {
    // A tier, not a mode: alone it would fall through to the CLI and be read as an operation.
    process.stderr.write('data-store: --mcp-write is a tier, not a mode: use it with --mcp.\n');
    process.exitCode = 2;
  } else if (argv.includes('--mcp')) {
    void guarded(runMcp(process.stdin, process.stdout, { tier: argv.includes('--mcp-write') ? 'write' : 'read' }));
  } else if (argv.includes('--repl')) void guarded(runRepl());
  else if (argv.includes('--sidecar')) void guarded(runSidecar());
  else if (argv.length === 0) void guarded(runApi());
  else void main();
}
/* v8 ignore stop */
