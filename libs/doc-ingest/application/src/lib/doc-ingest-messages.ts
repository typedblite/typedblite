/** Ingest the Markdown under a path into the document store (ADR-016 D1). One `path`, a file or a folder. */
export class IngestDocumentationCommand {
  public constructor(public readonly path: string) {}
}
