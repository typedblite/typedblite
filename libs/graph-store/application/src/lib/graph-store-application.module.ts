import { Module, type DynamicModule, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import { GRAPH_STORE_HANDLERS } from './graph-store-handlers.js';
import { GRAPH_REPOSITORY } from './graph-repository.token.js';

/**
 * 🔴 `withRepository` takes the provider rather than importing an infrastructure module.
 *
 * Nest resolves a provider within its **declaring** module's scope, so a token supplied by the
 * importing module is invisible to handlers declared here. `ScmApplicationModule.withPorts` and
 * `IamApplicationModule.withRepositories` exist for exactly this reason, and this is the third
 * context to need it.
 */
@Module({ imports: [CqrsModule], providers: GRAPH_STORE_HANDLERS, exports: [CqrsModule] })
export class GraphStoreApplicationModule {
  public static withRepository(repository: Provider): DynamicModule {
    return {
      module: GraphStoreApplicationModule,
      imports: [CqrsModule],
      providers: [repository, ...GRAPH_STORE_HANDLERS],
      exports: [CqrsModule, GRAPH_REPOSITORY],
    };
  }
}
