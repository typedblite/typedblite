import {
  CqrsToolRuntime,
  type ToolOperationDescriptor,
} from '@devx-micro/app-runtime';
import { createDocumentStoreToolOperations } from '@typedblite/document-store-application';
import { createGraphStoreToolOperations } from '@typedblite/graph-store-application';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { NestFactory } from '@nestjs/core';

import {
  DataStoreRuntimeModule,
  type DataStoreRuntimeOptions,
} from './data-store-runtime.module.js';
import { marker, WorkspaceError, type Workspace } from './project-marker.js';

export interface DataStoreTool {
  readonly runtime: CqrsToolRuntime;
  /**
   * 🔴 **Closes both stores.** `.mvp/document-store/` and `.mvp/graph-store/` are separate SQLite
   * files with separate locks, so a root that opened both holds both. A partial close leaves one
   * behind, and the next invocation fails on a store it never opened.
   */
  readonly close: () => Promise<void>;
}

async function tryResolveWorkspace(): Promise<Workspace | undefined> {
  const override = process.env['MVP_REPO_ROOT'];
  try {
    return await marker.findWorkspace(override);
  } catch (error) {
    if (error instanceof WorkspaceError) return undefined;
    throw error;
  }
}

/**
 * A descriptor that reports **why** it cannot run, instead of one that pretends not to exist.
 *
 * 🔴 Omitting domain operations in an unmarked directory makes `--help` lie and turns a workspace
 * problem into "unknown operation", which sends the reader looking for a typo. `mvp` established
 * this; the two roots agreeing matters more than either being clever.
 */
const unavailableWithoutWorkspace = (
  operation: ToolOperationDescriptor,
): ToolOperationDescriptor => ({
  ...operation,
  createRequest: () => {
    throw new WorkspaceError(
      `\`${operation.name}\` needs a Lean-Agile MVP project, and this directory is not one.\n` +
        'Run `mvp init` in the project root to create one.',
    );
  },
});

/**
 * 🔴 **Both descriptor lists, concatenated and otherwise untouched** — ADR-025 D2.
 *
 * Each descriptor keeps its own `validate` and `createRequest`, so there is no code between the
 * transport and the context's own descriptor, and therefore no place for an argument shape to
 * drift. `data-store document.search` and `document-store`'s `document.search` cannot diverge,
 * because they are the same object.
 */
export function dataStoreOperations(): readonly ToolOperationDescriptor[] {
  return [
    ...createDocumentStoreToolOperations(),
    ...createGraphStoreToolOperations(),
  ];
}

export interface CreateDataStoreToolOptions {
  /** Overrides workspace discovery. Tests pass a temporary marked directory. */
  readonly cwd?: string;
}

/** The project root, or nothing. `cwd` overrides discovery; tests pass a marked directory. */
export async function resolveRoot(
  options: CreateDataStoreToolOptions = {},
): Promise<string | undefined> {
  return options.cwd ?? (await tryResolveWorkspace())?.root;
}

export const runtimeOptionsFor = (root: string | undefined): DataStoreRuntimeOptions =>
  root
    ? {
        documents: { storagePath: marker.appStatePathOf(root, 'document-store') },
        graphs: { storagePath: marker.appStatePathOf(root, 'graph-store') },
      }
    : {};

/**
 * The operation list a transport should expose.
 *
 * 🔴 **Every transport uses this, and that is the point.** Without it the HTTP transport would list
 * the raw descriptors and fail an unmarked directory with a DI error instead of the ADR-017 D5
 * message — so the *same* app would explain itself on the CLI and not over HTTP. Conditional
 * composition is a property of the app, not of one entry point.
 */
export const operationsFor = (
  root: string | undefined,
): readonly ToolOperationDescriptor[] =>
  root
    ? dataStoreOperations()
    : dataStoreOperations().map(unavailableWithoutWorkspace);

export async function createDataStoreTool(
  options: CreateDataStoreToolOptions = {},
): Promise<DataStoreTool> {
  const root = await resolveRoot(options);

  const application = await NestFactory.createApplicationContext(
    await DataStoreRuntimeModule.forWorkspace(runtimeOptionsFor(root)),
    // 🔴 `abortOnError: false` is not optional. With Nest's default a bootstrap failure calls
    // `process.exit(1)` itself, and combined with `logger: false` it prints NOTHING — the first run
    // of `mvp`'s composition root exited 1 with zero bytes on both streams.
    { logger: false, abortOnError: false },
  );

  return {
    runtime: new CqrsToolRuntime({
      commandBus: application.get(CommandBus),
      queryBus: application.get(QueryBus),
      operations: operationsFor(root),
    }),
    close: () => application.close(),
  };
}
