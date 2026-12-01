import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import {
  DOCUMENT_REPOSITORY,
  DocumentStoreApplicationModule,
} from '@typedblite/document-store-application';
import { SqliteEngine } from '@typedblite/runtime';
import { appStatePathOf } from '@typedblite/workspace';
import { Module, type DynamicModule } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import {
  openDocumentStore,
  TypeDBLiteDocumentRepository,
} from './typedblite-document.repository.js';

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
    // An ESM package imports the ESM-only engine directly. In lean-agile-os this package was CommonJS
    // and had to load it through a dynamic-import fallback; that seam is gone here.
    const engine = new SqliteEngine(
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
