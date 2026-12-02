import { mkdir } from 'node:fs/promises';

import {
  GRAPH_REPOSITORY,
  GraphStoreApplicationModule,
} from '@typedblite/graph-store-application';
import { Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import {
  openGraphStore,
  TypeDBLiteGraphRepository,
  type OpenGraphStoreOptions,
} from './typedblite-graph.repository.js';

export interface GraphStoreRuntimeOptions extends OpenGraphStoreOptions {
  /**
   * 🔴 **In-memory is a choice, never a default.**
   *
   * `openGraphStore` forwards `storagePath` only when given one, and `TypeDBLiteDatabase.open` falls
   * back to `':memory:'` — so before this module, a root that simply forgot a location got a store
   * that accepted every write and lost all of them at exit, silently. Removing that meant making
   * the ephemeral case say so out loud rather than swapping one silent default for another.
   */
  readonly inMemory?: boolean;
}

/**
 * The composable form of `graph-store`, for a composition root — F3's `data-store`, as `mvp`
 * already does for SCM and Skills.
 *
 * 🔴 **It lives in a library, not in an app.** `ScmRuntimeModule` sat in `apps/tooling/scm/src/app/`
 * until a second root needed it and could not reach it. A module only its own app can import is not
 * composable, and the failure is invisible from inside — which is why
 * `test/composition-root.test.mts` imports this through the package entry point rather than by
 * relative path.
 *
 * 🔴 **The repository is passed *into* `withRepository`, not provided alongside it.** Nest resolves
 * a provider within its **declaring** module's scope, so a token supplied by an importing module is
 * invisible to the handlers declared in `GraphStoreApplicationModule`. That is the same reason
 * `ScmApplicationModule.withPorts` and `IamApplicationModule.withRepositories` exist.
 */
@Module({})
export class GraphStoreRuntimeModule {
  public static async forRepository(
    options: GraphStoreRuntimeOptions = {},
  ): Promise<DynamicModule> {
    const storagePath = await resolveStorageLocation(options);
    const { database } = await openGraphStore({
      ...(options.name ? { name: options.name } : {}),
      ...(options.engine ? { engine: options.engine } : {}),
      ...(storagePath ? { storagePath } : {}),
    });

    return {
      module: GraphStoreRuntimeModule,
      // An engine the caller supplied is the caller's to close; one opened here is ours.
      providers: options.engine
        ? []
        : [{ provide: GraphStoreShutdown, useValue: new GraphStoreShutdown(database) }],
      imports: [
        CqrsModule,
        GraphStoreApplicationModule.withRepository({
          provide: GRAPH_REPOSITORY,
          useValue: new TypeDBLiteGraphRepository(database),
        }),
      ],
      exports: [GraphStoreApplicationModule],
    };
  }
}

/**
 * 🔴 **Closes the store when the application closes, if this module opened it.** An open SQLite file
 * cannot be deleted on Windows (`EBUSY`), and a second root over the same directory finds it locked,
 * so a context that closes without closing its store leaves both problems behind.
 */
class GraphStoreShutdown implements OnApplicationShutdown {
  public constructor(private readonly database: { close(): Promise<void> }) {}

  public async onApplicationShutdown(): Promise<void> {
    await this.database.close();
  }
}

/**
 * 🔴 **Creates the directory, because neither engine will.**
 *
 * `node:sqlite` and LevelDB both refuse to create a parent directory, and they fail differently —
 * LevelDB reports `store-location-missing`, SQLite says only *"unable to open database file"*, with
 * no path and no hint. The `mkdir` that prevents it lived in `apps/tooling/mvp/src/main.ts`, so
 * every composition root had to know to repeat it and F3 would have been the first to find out it
 * had not. The guarantee travels with the module instead.
 */
async function resolveStorageLocation(
  options: GraphStoreRuntimeOptions,
): Promise<string | undefined> {
  if (options.engine || options.inMemory) return undefined;

  const location = options.storagePath;

  if (!location) {
    throw new Error(
      'GraphStoreRuntimeModule needs somewhere to put the store. Pass one of: ' +
        "`storagePath`, your own `engine`, or `inMemory: true` for an ephemeral store. " +
        'Defaulting silently to an in-memory store would accept every write and lose all of them at exit.',
    );
  }

  await mkdir(location, { recursive: true });
  return location;
}
