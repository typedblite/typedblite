import { Module, type DynamicModule, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import { IngestDocumentationHandler } from './ingest-documentation.handler.js';

export const DOC_INGEST_HANDLERS = [IngestDocumentationHandler];

/**
 * 🔴 `withReader` takes the corpus-reader provider rather than importing an infrastructure module, for the reason the stores'
 * `withRepository` does: Nest resolves a provider in its declaring module's scope. The handler also needs the buses, so
 * `CqrsModule` is imported here and the document store's handlers must be registered in the same application.
 */
@Module({})
export class DocIngestApplicationModule {
  public static withReader(reader: Provider): DynamicModule {
    return {
      module: DocIngestApplicationModule,
      imports: [CqrsModule],
      providers: [reader, ...DOC_INGEST_HANDLERS],
      exports: [CqrsModule],
    };
  }
}
