import { Module, type DynamicModule } from '@nestjs/common';
import { CorpusReader, DocIngestApplicationModule } from '@typedblite/doc-ingest-application';

import { FileSystemCorpusReader } from './file-system-corpus-reader.js';

export interface DocIngestRuntimeOptions {
  /** The project root, found by the composition root from the marker, as every other operation finds it. Nothing outside it is read. */
  readonly root: string;
  /** The project's name from the marker: documents are `<namespace>:<local-id>`. */
  readonly namespace: string;
}

/**
 * The composable form of the documentation ingest, for a composition root such as `data-store`.
 *
 * 🔴 **It needs the buses of the document store, and provides none.** The handler writes through `document.add`, `document.update`
 * and `document.remove`, so the root must also import the document store's runtime module; this one only supplies the file reader
 * bound to the project. Without a project there is no reader, so a root imports this only when it has found one.
 */
@Module({})
export class DocIngestRuntimeModule {
  public static forProject(options: DocIngestRuntimeOptions): DynamicModule {
    return {
      module: DocIngestRuntimeModule,
      imports: [
        DocIngestApplicationModule.withReader({
          provide: CorpusReader,
          useValue: new FileSystemCorpusReader(options.root, options.namespace),
        }),
      ],
      exports: [DocIngestApplicationModule],
    };
  }
}
