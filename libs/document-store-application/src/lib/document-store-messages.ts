import type {
  CompactionOptions,
  DocumentSearchCriteria,
  StoredDocument,
} from '@lean-agile-os/document-store-domain';

export class AddDocumentCommand {
  public constructor(public readonly document: StoredDocument) {}
}

export class GetDocumentQuery {
  public constructor(public readonly documentId: string) {}
}

export class SearchDocumentsQuery {
  public constructor(public readonly criteria: DocumentSearchCriteria) {}
}

export class RemoveDocumentCommand {
  public constructor(public readonly documentId: string) {}
}

/** Reclaim revision history, keeping every leaf (ADR-020 D4). */
export class CompactDocumentsCommand {
  public constructor(public readonly options: CompactionOptions = {}) {}
}
