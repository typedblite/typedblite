import type { PromiseAction } from '@cucumber/screenplay';
import {
  AddDocumentCommand,
  CompactDocumentsCommand,
  GetDocumentQuery,
  RemoveDocumentCommand,
  SearchDocumentsQuery,
} from '@typedblite/document-store-application';
import {
  namespacedId,
  type CompactionOptions,
  type CompactionOutcome,
  type DocumentFacet,
  type DocumentKind,
  type DocumentSearchCriteria,
  type DocumentSearchResult,
  type StoredDocument,
} from '@typedblite/document-store-domain';

import type { StoresWorld } from './world.js';

export interface DocumentSpec {
  readonly id: string;
  readonly title?: string;
  readonly kind?: DocumentKind;
  readonly body?: string;
  readonly facets?: readonly DocumentFacet[];
  readonly tags?: readonly string[];
}

/** A document as a scenario means it: an id and what differs from the plain default. */
export const documentOf = ({ id, title = id, kind = 'note', body = `# ${title}\n`, facets = [], tags = [] }: DocumentSpec): StoredDocument => ({
  documentId: namespacedId(id),
  title,
  kind,
  path: `docs/${id}.md`,
  body,
  facets,
  tags,
});

export const addDocument =
  (spec: DocumentSpec | StoredDocument): PromiseAction<void, StoresWorld> =>
  async (actor) =>
    actor.world.commands.execute(new AddDocumentCommand('documentId' in spec ? spec : documentOf(spec)));

export const removeDocument =
  (id: string): PromiseAction<void, StoresWorld> =>
  async (actor) =>
    actor.world.commands.execute(new RemoveDocumentCommand(namespacedId(id)));

export const compactDocuments =
  (options: CompactionOptions = {}): PromiseAction<CompactionOutcome, StoresWorld> =>
  async (actor) =>
    actor.world.commands.execute(new CompactDocumentsCommand(options));

export const documentWithId =
  (id: string): PromiseAction<StoredDocument | undefined, StoresWorld> =>
  async (actor) =>
    actor.world.queries.execute(new GetDocumentQuery(namespacedId(id)));

export const searchResultFor =
  (criteria: DocumentSearchCriteria): PromiseAction<DocumentSearchResult, StoresWorld> =>
  async (actor) =>
    actor.world.queries.execute(new SearchDocumentsQuery(criteria));
