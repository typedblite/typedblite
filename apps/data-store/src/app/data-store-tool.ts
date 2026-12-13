import {
  CqrsToolRuntime,
  type ToolOperationDescriptor,
} from '@devx-micro/app-runtime';
import { createDocIngestToolOperations } from '@typedblite/doc-ingest-application';
import { createDocumentStoreToolOperations } from '@typedblite/document-store-application';
import { createGraphStoreToolOperations } from '@typedblite/graph-store-application';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { NestFactory } from '@nestjs/core';

import {
  DataStoreRuntimeModule,
  type DataStoreRuntimeOptions,
  type DataStoreServerOptions,
} from './data-store-runtime.module.js';
import type { ProjectMarker } from '@devx-micro/project-marker';

import {
  hintFor,
  markerFor,
  WorkspaceError,
  type Workspace,
} from './project-marker.js';

export interface DataStoreTool {
  readonly runtime: CqrsToolRuntime;
  /** The list `runtime` was built from. The runtime never reads a descriptor's `inputSchema`; MCP does. */
  readonly operations: readonly ToolOperationDescriptor[];
  /**
   * 🔴 **Closes both stores.** `<marker>/document-store/` and `<marker>/graph-store/` are separate SQLite
   * files with separate locks, so a root that opened both holds both. A partial close leaves one
   * behind, and the next invocation fails on a store it never opened.
   */
  readonly close: () => Promise<void>;
}

async function tryResolveWorkspace(
  marker: ProjectMarker,
): Promise<Workspace | undefined> {
  const override = process.env['DATA_STORE_ROOT'];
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
 * problem into "unknown operation", which sends the reader looking for a typo. Every transport
 * explains an unmarked directory the same way, which matters more than any one being clever.
 */
const unavailableWithoutWorkspace = (
  operation: ToolOperationDescriptor,
  marker: ProjectMarker,
): ToolOperationDescriptor => ({
  ...operation,
  createRequest: () => {
    throw new WorkspaceError(
      `\`${operation.name}\` needs a project, and this directory is not one: ` +
        `there is no ${marker.directory}/project.json here or in any parent.\n` +
        hintFor(marker.directory),
    );
  },
});

/**
 * 🔴 **Both descriptor lists, concatenated and otherwise untouched**.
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
    ...createDocIngestToolOperations(),
  ];
}

export interface CreateDataStoreToolOptions {
  /** Overrides workspace discovery. Tests pass a temporary marked directory. */
  readonly cwd?: string;
  /**
   * The marker directory to look for and to keep the stores beneath, such as `.acme`. Falls back to
   * `DATA_STORE_MARKER_DIR`, then to `.data`.
   */
  readonly markerDirectory?: string;
}

/** The project root, or nothing. `cwd` overrides discovery; tests pass a marked directory. */
export async function resolveRoot(
  options: CreateDataStoreToolOptions = {},
  marker: ProjectMarker = markerFor(options.markerDirectory),
): Promise<string | undefined> {
  return options.cwd ?? (await tryResolveWorkspace(marker))?.root;
}

/** The project a run serves: its root and the namespace its documents take, both from the marker. */
export interface DataStoreProject {
  readonly root: string;
  readonly namespace: string;
}

/**
 * The root and the marker's project name, or nothing in an unmarked directory.
 *
 * 🔴 The namespace is **the project the marker names**, the same rule `namespacedId` documents. An override that names an unmarked
 * directory is trusted by the marker package and gets its synthetic project name, so a run is never without one.
 */
export async function resolveProject(
  options: CreateDataStoreToolOptions = {},
  marker: ProjectMarker = markerFor(options.markerDirectory),
): Promise<DataStoreProject | undefined> {
  const root = await resolveRoot(options, marker);
  if (!root) return undefined;
  const workspace = await marker.resolveWorkspace({ override: root });
  return { root, namespace: workspace.marker.project };
}

export const runtimeOptionsFor = (
  project: DataStoreProject | undefined,
  marker: ProjectMarker = markerFor(),
  environment: NodeJS.ProcessEnv = process.env,
): DataStoreRuntimeOptions => {
  if (!project) return {};
  const server = serverFromEnvironment(environment);
  return {
    documents: { storagePath: marker.appStatePathOf(project.root, 'document-store') },
    graphs: { storagePath: marker.appStatePathOf(project.root, 'graph-store') },
    docIngest: { root: project.root, namespace: project.namespace },
    ...(server ? { server } : {}),
  };
};

/** The engine asked for is unknown, or the server it needs is not named: a mistake in the configuration, reported plainly. */
export class EngineChoiceError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'EngineChoiceError';
  }
}

/** The variables `DATA_STORE_ENGINE=typedb` needs, in the order a message names them. */
const SERVER_VARIABLES = ['TYPEDB_URL', 'TYPEDB_DATABASE', 'TYPEDB_USERNAME', 'TYPEDB_PASSWORD'] as const;

/**
 * The TypeDB server to keep the stores on, from `DATA_STORE_ENGINE` (or `--engine`): `typedblite`, the default, keeps
 * them in files beneath the project; `typedb` keeps both on the server that `TYPEDB_URL`, `TYPEDB_DATABASE`,
 * `TYPEDB_USERNAME` and `TYPEDB_PASSWORD` name (ADR-019, Phase 03).
 *
 * @throws for any other engine, and for `typedb` with a variable missing, naming each one. The password's value never
 * appears in a message.
 */
export function serverFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): DataStoreServerOptions | undefined {
  const engine = environment['DATA_STORE_ENGINE'] || 'typedblite';
  if (engine === 'typedblite') return undefined;
  if (engine !== 'typedb') {
    throw new EngineChoiceError(`DATA_STORE_ENGINE is '${engine}': it takes 'typedblite' (the default) or 'typedb'.`);
  }
  const missing = SERVER_VARIABLES.filter((name) => !environment[name]);
  if (missing.length > 0) {
    throw new EngineChoiceError(
      `DATA_STORE_ENGINE is 'typedb', which keeps the stores on a TypeDB server, but ${missing.join(', ')} ` +
        `${missing.length === 1 ? 'is' : 'are'} not set. It needs ${SERVER_VARIABLES.join(', ')}.`,
    );
  }
  return {
    address: environment['TYPEDB_URL'] as string,
    database: environment['TYPEDB_DATABASE'] as string,
    username: environment['TYPEDB_USERNAME'] as string,
    password: environment['TYPEDB_PASSWORD'] as string,
  };
}

/**
 * The operation list a transport should expose.
 *
 * 🔴 **Every transport uses this, and that is the point.** Without it the HTTP transport would list
 * the raw descriptors and fail an unmarked directory with a DI error instead of the explanatory
 * message — so the *same* app would explain itself on the CLI and not over HTTP. Conditional
 * composition is a property of the app, not of one entry point.
 */
export const operationsFor = (
  root: string | undefined,
  marker: ProjectMarker = markerFor(),
): readonly ToolOperationDescriptor[] =>
  root
    ? dataStoreOperations()
    : dataStoreOperations().map((operation) =>
        unavailableWithoutWorkspace(operation, marker),
      );

export async function createDataStoreTool(
  options: CreateDataStoreToolOptions = {},
): Promise<DataStoreTool> {
  // 🔴 Built first and outside any `try`: a refused directory is a `WorkspaceError`, which
  // `tryResolveWorkspace` would otherwise read as "no project here" and hide the real mistake.
  const marker = markerFor(options.markerDirectory);
  const project = await resolveProject(options, marker);
  const root = project?.root;

  const application = await NestFactory.createApplicationContext(
    await DataStoreRuntimeModule.forWorkspace(runtimeOptionsFor(project, marker)),
    // 🔴 `abortOnError: false` is not optional. With Nest's default a bootstrap failure calls
    // `process.exit(1)` itself, and combined with `logger: false` it prints NOTHING — the first run
    // of a composition root like this one exited 1 with zero bytes on both streams.
    { logger: false, abortOnError: false },
  );

  const operations = operationsFor(root, marker);
  return {
    runtime: new CqrsToolRuntime({
      commandBus: application.get(CommandBus),
      queryBus: application.get(QueryBus),
      operations,
    }),
    operations,
    close: () => application.close(),
  };
}
