import { Module, type DynamicModule, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import { DOCUMENT_STORE_HANDLERS } from './document-store-handlers.js';
import { DOCUMENT_REPOSITORY } from './document-repository.token.js';

/**
 * 🔴 `withRepository` takes the provider rather than importing an infrastructure module.
 *
 * Nest resolves a provider within its **declaring** module's scope, so a token supplied by the
 * importing module is invisible to handlers declared here. `ScmApplicationModule.withPorts`,
 * `IamApplicationModule.withRepositories` and `GraphStoreApplicationModule.withRepository` exist
 * for the same reason; this is the fourth context to need it.
 */
@Module({
  imports: [CqrsModule],
  providers: DOCUMENT_STORE_HANDLERS,
  exports: [CqrsModule],
})
export class DocumentStoreApplicationModule {
  public static withRepository(repository: Provider): DynamicModule {
    return {
      module: DocumentStoreApplicationModule,
      imports: [CqrsModule],
      providers: [repository, ...DOCUMENT_STORE_HANDLERS],
      exports: [CqrsModule, DOCUMENT_REPOSITORY],
    };
  }
}
