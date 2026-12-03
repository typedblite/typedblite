import type { PromiseAction } from '@cucumber/screenplay';
import { IngestDocumentationCommand, type IngestReport } from '@typedblite/doc-ingest-application';
import { GetDocumentQuery } from '@typedblite/document-store-application';
import type { RevisedDocument } from '@typedblite/document-store-domain';

import type { StoresWorld } from './world.js';

/** Ingest the Markdown under a project-relative path, through the real command bus, into the in-memory document store. */
export const ingestDocumentation =
  (path: string): PromiseAction<IngestReport, StoresWorld> =>
  async (actor) =>
    actor.world.commands.execute(new IngestDocumentationCommand(path));

/** A stored document by its **full** id (`acme:adr-001-x`): the ingest namespaces by the project, not by the default. */
export const storedDocument =
  (documentId: string): PromiseAction<RevisedDocument | undefined, StoresWorld> =>
  async (actor) =>
    actor.world.queries.execute(new GetDocumentQuery(documentId));
