import {
  DocumentStoreRuntimeModule,
  type DocumentStoreRuntimeOptions,
} from '@lean-agile-os/document-store-infrastructure';
import {
  GraphStoreRuntimeModule,
  type GraphStoreRuntimeOptions,
} from '@lean-agile-os/graph-store-infrastructure';
import { Module, type DynamicModule } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

export interface DataStoreRuntimeOptions {
  /** Absent in an unmarked directory — the case `mvp init` exists to end (ADR-017 D5). */
  readonly documents?: DocumentStoreRuntimeOptions;
  readonly graphs?: GraphStoreRuntimeOptions;
}

/**
 * `data-store` — the composition root over the store contexts
 * ([ADR-025](../../../../../docs/architecture/adr-025-the-datastore-composition-root.md)).
 *
 * 🔴 **It composes the runtime modules and never reaches past them.** Each module already opens its
 * own store, creates its own directory and refuses to guess a location — and
 * `document-store-infrastructure` crosses the CommonJS→ESM seam internally to construct an
 * ESM-only `SqliteEngine`. A root that built its own engine would be the second place to get that
 * wrong.
 *
 * 🔴 **No `mkdir` here, and its absence is the point.** `mvp`'s `main.ts` still creates four
 * directories by hand for SCM and Skills, because their runtime modules do not. F1 Phase 02 and F2
 * Phase 03 moved that guarantee into the modules, and this root is the first thing to benefit.
 *
 * **Composition is conditional**, as `mvp`'s is: both contexts need a workspace root to place their
 * stores, and an unmarked directory has none. What an unmarked directory gets is not a shorter help
 * listing — every operation is still listed — but a loud ADR-017 D5 error when one is invoked.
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
