import type {
  CompactionOptions,
  DocumentListCriteria,
  DocumentSearchCriteria,
  StoredDocument,
} from '@typedblite/document-store-domain';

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

/** Reclaim revision history, keeping every leaf (ADR-003 D4). */
export class CompactDocumentsCommand {
  public constructor(public readonly options: CompactionOptions = {}) {}
}

/** Replace a stored document's content in one transaction (ADR-016 D8). */
export class UpdateDocumentCommand {
  public constructor(public readonly document: StoredDocument) {}
}

/** Page through documents without their bodies (ADR-016 D8). */
export class ListDocumentsQuery {
  public constructor(public readonly criteria: DocumentListCriteria = {}) {}
}
