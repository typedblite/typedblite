import { DocIngestRuntimeModule, type DocIngestRuntimeOptions } from '@typedblite/doc-ingest-infrastructure';
import {
  DocumentStoreRuntimeModule,
  type DocumentStoreRuntimeOptions,
} from '@typedblite/document-store-infrastructure';
import {
  GraphStoreRuntimeModule,
  type GraphStoreRuntimeOptions,
} from '@typedblite/graph-store-infrastructure';
import { Module, type DynamicModule } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

export interface DataStoreRuntimeOptions {
  /** Absent in an unmarked directory, where there is no root to place a store beneath. */
  readonly documents?: DocumentStoreRuntimeOptions;
  readonly graphs?: GraphStoreRuntimeOptions;
  /** The project's root and namespace, from its marker. Absent in an unmarked directory, which has neither. */
  readonly docIngest?: DocIngestRuntimeOptions;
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
    return {
      module: DataStoreRuntimeModule,
      imports: [
        CqrsModule,
        ...(options.documents
          ? [await DocumentStoreRuntimeModule.forRepository(options.documents)]
          : []),
        ...(options.graphs
          ? [await GraphStoreRuntimeModule.forRepository(options.graphs)]
          : []),
        ...(options.docIngest && options.documents ? [DocIngestRuntimeModule.forProject(options.docIngest)] : []),
      ],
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
