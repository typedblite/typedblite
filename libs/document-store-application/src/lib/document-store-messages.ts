import type { StoredDocument } from '@lean-agile-os/document-store-domain';

export class AddDocumentCommand {
  public constructor(public readonly document: StoredDocument) {}
}

export class GetDocumentQuery {
  public constructor(public readonly documentId: string) {}
}
