import { DocIngestRuntimeModule, type DocIngestRuntimeOptions } from '@typedblite/doc-ingest-infrastructure';
import {
  DocumentStoreRuntimeModule,
  type DocumentStoreRuntimeOptions,
} from '@typedblite/document-store-infrastructure';
import {
  GraphStoreRuntimeModule,
  type GraphStoreRuntimeOptions,
} from '@typedblite/graph-store-infrastructure';
import { Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

export interface DataStoreRuntimeOptions {
  /** Absent in an unmarked directory, where there is no root to place a store beneath. */
  readonly documents?: DocumentStoreRuntimeOptions;
  readonly graphs?: GraphStoreRuntimeOptions;
  /** The project's root and namespace, from its marker. Absent in an unmarked directory, which has neither. */
  readonly docIngest?: DocIngestRuntimeOptions;
  /**
   * A TypeDB server to keep both stores on, in place of their files (ADR-019, Phase 03). Both stores share its one
   * database, which is created when missing. Full-text search and compaction then refuse by name (ADR-019 D7).
   */
  readonly server?: DataStoreServerOptions;
}

/**
 * How to reach the TypeDB server, as `@typedblite/typedb-server` takes it.
 *
 * @privateRemarks
 * Written out here rather than imported, so the published types of this package name nothing it does not depend on.
 */
export interface DataStoreServerOptions {
  /** The server's HTTP address, as `http://host:8000`. */
  readonly address: string;
  /** The database both stores use. */
  readonly database: string;
  readonly username: string;
  /** Never appears in a message. */
  readonly password: string;
}

/**
 * `data-store` — the composition root over the store contexts.
 *
 * 🔴 **It composes the runtime modules and never reaches past them.** Each module already opens its
 * own store, creates its own directory and refuses to guess a location — and
 * `document-store-infrastructure` crosses the CommonJS→ESM seam internally to construct an
 * ESM-only `SqliteEngine`. A root that built its own engine would be the second place to get that
 * wrong.
 *
 * 🔴 **No `mkdir` here, and its absence is the point.** A composition root that creates its stores'
 * directories by hand has to know to, and each new root would have to repeat it. The guarantee
 * moved into the runtime modules, so this root gets it from both contexts.
 *
 * **Composition is conditional**: both contexts need a workspace root to place their
 * stores, and an unmarked directory has none. What an unmarked directory gets is not a shorter help
 * listing — every operation is still listed — but a loud error when one is invoked.
 */
@Module({})
export class DataStoreRuntimeModule {
  public static async forWorkspace(
    options: DataStoreRuntimeOptions,
  ): Promise<DynamicModule> {
    const engine =
      options.server && (options.documents || options.graphs) ? await connectServer(options.server) : undefined;
    // On a server, both stores take the one engine, and their file locations are not used.
    const onServer = <T extends object>(store: T): T => (engine ? { ...store, engine } : store);
    let imports: DynamicModule['imports'];
    try {
      imports = [
        CqrsModule,
        ...(options.documents
          ? [await DocumentStoreRuntimeModule.forRepository(onServer(options.documents))]
          : []),
        ...(options.graphs
          ? [await GraphStoreRuntimeModule.forRepository(onServer(options.graphs))]
          : []),
        ...(options.docIngest && options.documents ? [DocIngestRuntimeModule.forProject(options.docIngest)] : []),
      ];
    } catch (error) {
      // A store refused its schema: nothing else will close the engine opened above.
      await engine?.close();
      throw error;
    }
    return {
      module: DataStoreRuntimeModule,
      // The stores leave an engine they were given to its maker, so this module closes the server's.
      providers: engine ? [{ provide: ServerEngineShutdown, useValue: new ServerEngineShutdown(engine) }] : [],
      imports,
      // 🔴 Exported so a module importing this one can inject `CommandBus` and `QueryBus`.
      //
      // Nest resolves a provider within its **declaring** module's scope, so `CqrsModule` being
      // imported here does not make the buses visible to `AppModule` — which needs them to build
      // the `CqrsToolRuntime` the HTTP controller dispatches through. Without this the app boots
      // as far as instantiating providers and dies with "Nest can't resolve dependencies of
      // CqrsToolRuntime (?, ...)", naming the bus rather than the missing export.
      //
      // The same scoping rule is why `GraphStoreApplicationModule.withRepository` takes a provider
      // instead of importing an infrastructure module.
      exports: [CqrsModule],
    };
  }
}

/** Closes the TypeDB server engine both stores share when the application closes. It never deletes the database. */
class ServerEngineShutdown implements OnApplicationShutdown {
  public constructor(private readonly engine: { close(): Promise<void> }) {}

  public async onApplicationShutdown(): Promise<void> {
    await this.engine.close();
  }
}

/**
 * The engine both stores share on a TypeDB server, creating its database when missing (ADR-019 D4: a store's own).
 *
 * @privateRemarks
 * 🔴 **Loaded only when asked for.** `@typedblite/typedb-server` stays private until Phase 04 of the adapter publishes
 * it, so it is a development dependency here, not a dependency: a published `data-store` that imported it at load would
 * fail to start for everyone. Until then the server engine works from this repository and nowhere else, and says so.
 */
async function connectServer(server: DataStoreServerOptions): Promise<NonNullable<DocumentStoreRuntimeOptions['engine']>> {
  let adapter: typeof import('@typedblite/typedb-server');
  try {
    adapter = await import('@typedblite/typedb-server');
  } catch (error) {
    throw new Error(
      'The TypeDB server engine needs @typedblite/typedb-server, which is not published yet: ' +
        'it runs from the TypeDBLite repository only.',
      { cause: error },
    );
  }
  return adapter.TypeDBServerEngine.connect({ ...server, createDatabase: 'if-missing' });
}
