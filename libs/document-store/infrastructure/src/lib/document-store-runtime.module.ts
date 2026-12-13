import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import {
  DOCUMENT_REPOSITORY,
  DocumentStoreApplicationModule,
} from '@typedblite/document-store-application';
import type { EmbeddedDatabase } from '@typedblite/node-host';
import { SqliteEngine } from '@typedblite/runtime';
import { Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import {
  openDocumentStore,
  TypeDBLiteDocumentRepository,
} from './typedblite-document.repository.js';

export interface DocumentStoreRuntimeOptions {
  readonly name?: string;
  readonly storagePath?: string;
  /**
   * 🔴 **In-memory is a choice, never a default.** `TypeDBLiteDatabase.open` falls back to `':memory:'`
   * when given no location, so before this module a root that forgot one got a store that accepted
   * every write and lost all of them at exit, silently. `graph-store` removes the same trap in the
   * same way.
   */
  readonly inMemory?: boolean;
  /**
   * An engine the caller made and keeps, such as a TypeDB server's (ADR-019 D7). Its store is the caller's to close. An
   * engine with no change log runs the store without search and compaction, which then refuse by name.
   */
  readonly engine?: EmbeddedDatabase;
}

/** The engine's change log, when it has one: TypeDBLite's own engine does, a TypeDB server does not. */
const withChangeLog = (engine: EmbeddedDatabase): SqliteEngine | undefined =>
  'changeLog' in engine ? (engine as SqliteEngine) : undefined;

/**
 * The composable form of `document-store`, for a composition root such as `data-store`.
 *
 * 🔴 **It lives in a library, not an app.** A runtime module kept inside an app is unreachable by a
 * second root that needs it; the guard in
 * `test/composition-root.test.mts` imports this through the package entry point for that reason.
 *
 * 🔴 **The engine is constructed here and handed to both halves**, unless the caller supplies one.
 * `TypeDBLiteDatabase.open` would otherwise build one internally that nobody can reach — and `search`
 * needs `changeLog.fullText`, which lives on the engine. A repository given only the database cannot
 * search. A supplied engine with no change log (a TypeDB server's) runs the store with search and
 * compaction refused by name (ADR-019 D7).
 */
@Module({})
export class DocumentStoreRuntimeModule {
  public static async forRepository(
    options: DocumentStoreRuntimeOptions = {},
  ): Promise<DynamicModule> {
    const storagePath = await resolveStorageLocation(options);
    // An ESM package imports the ESM-only engine directly. A CommonJS package would have to load it
    // through a dynamic-import fallback; that seam does not exist here.
    const engine =
      options.engine ??
      new SqliteEngine(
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
      // An engine the caller supplied is the caller's to close; one made here is ours.
      providers: options.engine
        ? []
        : [{ provide: DocumentStoreShutdown, useValue: new DocumentStoreShutdown(database) }],
      imports: [
        CqrsModule,
        DocumentStoreApplicationModule.withRepository({
          provide: DOCUMENT_REPOSITORY,
          useValue: new TypeDBLiteDocumentRepository(database, withChangeLog(engine)),
        }),
      ],
      exports: [DocumentStoreApplicationModule],
    };
  }
}

/**
 * 🔴 **Closes the store when the application closes.** This module constructs the engine, so nothing
 * else will release it. An open SQLite file cannot be deleted on Windows (`EBUSY`), and a second
 * root over the same directory finds it locked, so a context that closes without closing its store
 * leaves both problems behind.
 */
class DocumentStoreShutdown implements OnApplicationShutdown {
  public constructor(private readonly database: { close(): Promise<void> }) {}

  public async onApplicationShutdown(): Promise<void> {
    await this.database.close();
  }
}

/**
 * 🔴 **Creates the directory, because neither engine will.**
 *
 * `node:sqlite` and LevelDB both refuse to create a parent directory and fail differently — LevelDB
 * reports `store-location-missing`, SQLite says only *"unable to open database file"*, with no path
 * and no hint. A composition root that made those directories itself would have to repeat the
 * calls, and every new root would have to know to. `graph-store` keeps the guarantee in its
 * module the same way, so a root inherits it from both contexts.
 */
async function resolveStorageLocation(
  options: DocumentStoreRuntimeOptions,
): Promise<string | undefined> {
  if (options.engine || options.inMemory) return undefined;

  const location = options.storagePath;

  if (!location) {
    throw new Error(
      'DocumentStoreRuntimeModule needs somewhere to put the store. Pass one of: ' +
        '`storagePath`, your own `engine`, or `inMemory: true` ' +
        'for an ephemeral store. Defaulting silently to an in-memory store would accept every ' +
        'write and lose all of them at exit.',
    );
  }

  await mkdir(location, { recursive: true });
  return location;
}
