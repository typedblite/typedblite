import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  DOCUMENT_REPOSITORY,
  DocumentStoreApplicationModule,
} from '@lean-agile-os/document-store-application';
import { installedRuntimeEntry } from '@typedblite/node-host';
import type { SqliteEngine } from '@typedblite/runtime';
import { appStatePathOf } from '@lean-agile-os/workspace';
import { Module, type DynamicModule } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import {
  openDocumentStore,
  TypeDBLiteDocumentRepository,
} from './typedblite-document.repository';

export interface DocumentStoreRuntimeOptions {
  readonly name?: string;
  /** Repository root. The store goes to `<cwd>/.mvp/document-store` (ADR-017 D3). */
  readonly cwd?: string;
  readonly storagePath?: string;
  /**
   * 🔴 **In-memory is a choice, never a default.** `TypeDBLiteDatabase.open` falls back to `':memory:'`
   * when given no location, so before this module a root that forgot one got a store that accepted
   * every write and lost all of them at exit, silently. `graph-store` removed the same trap in
   * F1 Phase 02; this is the same removal for the second context.
   */
  readonly inMemory?: boolean;
}

/**
 * The composable form of `document-store`, for a composition root — F3's `data-store`.
 *
 * 🔴 **It lives in a library, not an app.** `ScmRuntimeModule` sat in `apps/tooling/scm/src/app/`
 * until a second root needed it and could not reach it; the guard in
 * `test/composition-root.test.mts` imports this through the package entry point for that reason.
 *
 * 🔴 **The engine is constructed here and handed to both halves.** `TypeDBLiteDatabase.open` would
 * otherwise build one internally that nobody can reach — and `search` needs `changeLog.fullText`,
 * which lives on the engine. A repository given only the database cannot search.
 */
@Module({})
export class DocumentStoreRuntimeModule {
  public static async forRepository(
    options: DocumentStoreRuntimeOptions = {},
  ): Promise<DynamicModule> {
    const storagePath = await resolveStorageLocation(options);
    const Engine = await loadSqliteEngine();
    const engine = new Engine(
      storagePath
        ? join(storagePath, `${options.name ?? 'document-store'}.db`)
        : ':memory:',
    );
    const { database } = await openDocumentStore({
      ...(options.name ? { name: options.name } : {}),
      engine,
    });

    return {
      module: DocumentStoreRuntimeModule,
      imports: [
        CqrsModule,
        DocumentStoreApplicationModule.withRepository({
          provide: DOCUMENT_REPOSITORY,
          useValue: new TypeDBLiteDocumentRepository(database, engine),
        }),
      ],
      exports: [DocumentStoreApplicationModule],
    };
  }
}


/**
 * 🔴 **The ESM-only engine, loaded from a CommonJS package.**
 *
 * `typedblite-runtime` is `"type": "module"` and reaches ESM-only `langium`; this package is
 * `"type": "commonjs"`. A plain `import { SqliteEngine }` used as a **value** survives the
 * transpile as a `require`, and dies with `ERR_PACKAGE_PATH_NOT_EXPORTED` naming *langium* — an
 * error that mentions neither package actually in conflict.
 *
 * 🔴 The `new Function` is not superstition. TypeScript and swc both downlevel a literal
 * `import()` to a `require` under `module: commonjs`; building the call at runtime is what stops
 * them seeing it. `loadSqliteEngine` in `@typedblite/node-host`'s `typedblite-database.ts` carries the same trick and predicted
 * this: *"Recreating it is the honest cost of making an ESM-only engine the default from a
 * CommonJS package."*
 *
 * This is invisible to a type-only import — `typedblite-document.repository.ts` mentions
 * `SqliteEngine` in type position only, so esbuild elides it entirely and its tests pass. The
 * failure appears the moment something **constructs** one, which is here.
 */
async function loadSqliteEngine(): Promise<new (location?: string) => SqliteEngine> {
  type Runtime = { SqliteEngine: new (location?: string) => SqliteEngine };
  const specifier = '@typedblite/runtime';

  // 🔴 **Try the real import, then fall back — the same two-loader problem
  // `@typedblite/node-host`'s `typedblite-database.ts` carries, and the second copy of it.** Under `module: commonjs` a plain `import()` is
  // downlevelled to `require` and fails on an ESM-only package, which is what `new Function` hides
  // it from. Under a real ESM loader the trick is what breaks: a function built that way has no
  // dynamic-import callback. Attempting the import is the only honest test of which world this is.
  let runtime: Runtime;
  try {
    // 🔴 A **literal**, not `specifier`. Webpack cannot statically analyse a variable request
    // and warns "critical dependency: the request of a dependency is an expression", which
    // also stops `webpackIgnore` applying to it.
    runtime = await import(
      /* webpackIgnore: true */ '@typedblite/runtime'
    );
    // 🔴 Webpack caches a partially-initialised module (empty {}) when module-level
    // initialisation throws — require("langium") fails in a CJS bundle because langium is
    // ESM-only. The error is swallowed by the cache and never propagates here. Explicitly
    // verify the export so the new Function fallback runs when needed.
    if (!runtime.SqliteEngine) {
      throw new Error('webpack returned empty module for @typedblite/runtime');
    }
  } catch (nativeError) {
    try {
      // 🔴 Resolve the installed package from `__dirname`, as `@typedblite/node-host`'s `typedblite-database.ts` does and for the
      // same reason: a bare specifier resolves from the cwd, and nothing is vendored inside the bundle.
      const esmPath = pathToFileURL(installedRuntimeEntry(__dirname)).href;
      runtime = await (
        new Function('p', 'return import(p);') as (p: string) => Promise<Runtime>
      )(esmPath);
      if (!runtime.SqliteEngine) {
        throw new Error('@typedblite/runtime loaded from the installed package but SqliteEngine is missing');
      }
    } catch (trickError) {
      const reason = (error: unknown) =>
        error instanceof Error ? error.message : String(error);
      throw new Error(
        `Could not load ${specifier}. ` +
          `Native import: ${reason(nativeError)}. ` +
          `CommonJS fallback: ${reason(trickError)}.`,
      );
    }
  }

  return runtime.SqliteEngine;
}

/** `<root>/.mvp/document-store`, never `<root>/.data/` (ADR-017 D3). */
export function defaultStorageLocation(cwd: string): string {
  return appStatePathOf(cwd, 'document-store');
}

/**
 * 🔴 **Creates the directory, because neither engine will.**
 *
 * `node:sqlite` and LevelDB both refuse to create a parent directory and fail differently — LevelDB
 * reports `store-location-missing`, SQLite says only *"unable to open database file"*, with no path
 * and no hint. Those `mkdir` calls live in `apps/tooling/mvp/src/main.ts` for SCM and Skills, so
 * every composition root has to know to repeat them. `graph-store` moved the guarantee into its
 * module in F1 Phase 02; this does the same, so F3 inherits it from both contexts it proxies.
 */
async function resolveStorageLocation(
  options: DocumentStoreRuntimeOptions,
): Promise<string | undefined> {
  if (options.inMemory) return undefined;

  const location =
    options.storagePath ??
    (options.cwd ? defaultStorageLocation(options.cwd) : undefined);

  if (!location) {
    throw new Error(
      'DocumentStoreRuntimeModule needs somewhere to put the store. Pass one of: ' +
        '`cwd` (the store goes to <cwd>/.mvp/document-store), `storagePath`, or `inMemory: true` ' +
        'for an ephemeral store. Defaulting silently to an in-memory store would accept every ' +
        'write and lose all of them at exit.',
    );
  }

  await mkdir(location, { recursive: true });
  return location;
}
