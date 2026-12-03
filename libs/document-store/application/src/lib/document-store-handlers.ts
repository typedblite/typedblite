import { Inject } from '@nestjs/common';
import {
  CommandHandler,
  EventBus,
  ICommandHandler,
  IQueryHandler,
  QueryHandler,
} from '@nestjs/cqrs';
import { DocumentAddedEvent } from '@typedblite/document-store-domain';
import type {
  DocumentRepository,
  DocumentListResult,
  DocumentSearchResult,
  DocumentUpdateOutcome,
  RevisedDocument,
  StoredDocument,
} from '@typedblite/document-store-domain';

import {
  AddDocumentCommand,
  GetDocumentQuery,
  ListDocumentsQuery,
  UpdateDocumentCommand,
  CompactDocumentsCommand,
  RemoveDocumentCommand,
  SearchDocumentsQuery,
} from './document-store-messages.js';
import { DOCUMENT_REPOSITORY } from './document-repository.token.js';

@CommandHandler(AddDocumentCommand)
export class AddDocumentHandler implements ICommandHandler<AddDocumentCommand> {
  public constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repository: DocumentRepository,
    // 🔴 `@Inject(EventBus)` explicitly, NOT a bare typed parameter.
    //
    // Nest resolves an untokenised constructor parameter from `design:paramtypes`, which exists
    // only where the compiler emits decorator metadata. ts-jest does; **tsx/esbuild does not**. In
    // `graph-store` that cost a 90-second timeout in the one fixture that proved the capability by
    // running it. An explicit token needs no metadata and works under both runners.
    @Inject(EventBus) private readonly eventBus: EventBus,
  ) {}

  public async execute({ document }: AddDocumentCommand): Promise<void> {
    const { diagnostics } = await this.repository.add(document);
    this.eventBus.publish(
      new DocumentAddedEvent(document.documentId, document.kind, diagnostics),
    );
  }
}

@CommandHandler(UpdateDocumentCommand)
export class UpdateDocumentHandler implements ICommandHandler<UpdateDocumentCommand> {
  public constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repository: DocumentRepository,
  ) {}

  public async execute({ document }: UpdateDocumentCommand): Promise<DocumentUpdateOutcome> {
    return this.repository.update(document);
  }
}

@QueryHandler(ListDocumentsQuery)
export class ListDocumentsHandler implements IQueryHandler<ListDocumentsQuery> {
  public constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repository: DocumentRepository,
  ) {}

  public async execute({ criteria }: ListDocumentsQuery): Promise<DocumentListResult> {
    return this.repository.list(criteria);
  }
}

@QueryHandler(GetDocumentQuery)
export class GetDocumentHandler implements IQueryHandler<GetDocumentQuery> {
  public constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repository: DocumentRepository,
  ) {}

  public async execute({
    documentId,
  }: GetDocumentQuery): Promise<RevisedDocument | undefined> {
    return this.repository.get(documentId);
  }
}

@QueryHandler(SearchDocumentsQuery)
export class SearchDocumentsHandler
  implements IQueryHandler<SearchDocumentsQuery>
{
  public constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repository: DocumentRepository,
  ) {}

  public async execute({
    criteria,
  }: SearchDocumentsQuery): Promise<DocumentSearchResult> {
    return this.repository.search(criteria);
  }
}

@CommandHandler(RemoveDocumentCommand)
export class RemoveDocumentHandler
  implements ICommandHandler<RemoveDocumentCommand>
{
  public constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repository: DocumentRepository,
  ) {}

  public async execute({ documentId }: RemoveDocumentCommand): Promise<void> {
    await this.repository.remove(documentId);
  }
}

@CommandHandler(CompactDocumentsCommand)
export class CompactDocumentsHandler
  implements ICommandHandler<CompactDocumentsCommand>
{
  public constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repository: DocumentRepository,
  ) {}

  public execute({ options }: CompactDocumentsCommand) {
    return this.repository.compact(options);
  }
}

export const DOCUMENT_STORE_HANDLERS = [
  AddDocumentHandler,
  UpdateDocumentHandler,
  ListDocumentsHandler,
  GetDocumentHandler,
  SearchDocumentsHandler,
  RemoveDocumentHandler,
  CompactDocumentsHandler,
];
