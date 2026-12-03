import { Inject } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler, QueryBus } from '@nestjs/cqrs';
import {
  extractDocument,
  resolveEdges,
  type DocumentKind,
  type Extraction,
  type KnownDocument,
  type Problem,
} from '@typedblite/doc-ingest-domain';
import {
  AddDocumentCommand,
  GetDocumentQuery,
  ListDocumentsQuery,
  RemoveDocumentCommand,
  UpdateDocumentCommand,
} from '@typedblite/document-store-application';
import { documentRevision, type DocumentListResult, type DocumentSummary, type RevisedDocument } from '@typedblite/document-store-domain';

import { CorpusReader, type Corpus } from './corpus-reader.js';
import { IngestDocumentationCommand } from './doc-ingest-messages.js';
import type { IngestReport, KindCounts, NotIngested, RetiredDocument } from './ingest-report.js';

const PAGE = 500;

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * `documentation.ingest` (ADR-016 D1, D9, D10): read the Markdown under a path, and make the document store say what the files say.
 *
 * - **A new document is added, a changed one is updated in place, an identical one is not written at all.** Identical is decided here,
 *   by the document store's own revision digest over title, kind, path, body and the *sets* of facets and tags, so a second run
 *   of the same ingest writes nothing and changes no revision.
 * - **A file sweeps nothing. A folder retires** each stored document under it that this run did not produce, and touches nothing
 *   outside it. A file that exists but could not be read is not retired, and neither is anything under a directory the walk
 *   excluded: absence of evidence is not deletion.
 * - **Problems are data.** A malformed file is still a document with a problem beside it; a file the store refuses goes in
 *   `notIngested`. Only a path that cannot be read at all throws, and that is `CorpusError`.
 */
@CommandHandler(IngestDocumentationCommand)
export class IngestDocumentationHandler implements ICommandHandler<IngestDocumentationCommand> {
  public constructor(
    @Inject(CorpusReader) private readonly reader: CorpusReader,
    // 🔴 Explicit tokens: tsx/esbuild emits no decorator metadata (see the document store's handlers).
    @Inject(CommandBus) private readonly commands: CommandBus,
    @Inject(QueryBus) private readonly queries: QueryBus,
  ) {}

  public async execute({ path }: IngestDocumentationCommand): Promise<IngestReport> {
    const corpus = await this.reader.read(path);
    const notIngested: NotIngested[] = [];
    const extractions = this.extract(corpus, notIngested);

    const stored = await this.listStored();
    const storedById = new Map(stored.map((document) => [document.documentId, document]));

    const counts = new Map<DocumentKind, { added: number; updated: number; unchanged: number }>();
    const bump = (kind: DocumentKind, which: keyof KindCounts) => {
      const row = counts.get(kind) ?? { added: 0, updated: 0, unchanged: 0 };
      row[which] += 1;
      counts.set(kind, row);
    };

    const ingestedIds = new Set<string>();
    for (const { document } of extractions) {
      try {
        const existing = storedById.get(document.documentId);
        if (!existing) {
          await this.commands.execute(new AddDocumentCommand(document));
          bump(document.kind, 'added');
        } else {
          const current = (await this.queries.execute(new GetDocumentQuery(document.documentId))) as RevisedDocument | undefined;
          if (current && documentRevision(current) === documentRevision(document)) {
            bump(document.kind, 'unchanged');
          } else {
            await this.commands.execute(new UpdateDocumentCommand(document));
            bump(document.kind, 'updated');
          }
        }
        ingestedIds.add(document.documentId);
      } catch (error) {
        notIngested.push({ path: document.path, reason: reasonOf(error) });
      }
    }

    const retired = await this.retire(corpus, extractions, ingestedIds, stored, notIngested);

    const known: KnownDocument[] = [
      ...new Map<string, KnownDocument>([
        ...stored.map((document): [string, KnownDocument] => [document.documentId, { documentId: document.documentId, path: document.path }]),
        ...extractions.map(({ document }): [string, KnownDocument] => [document.documentId, { documentId: document.documentId, path: document.path }]),
      ]).values(),
    ].filter((document) => !retired.some((gone) => gone.documentId === document.documentId));

    return this.report(corpus, extractions, known, counts, retired, notIngested);
  }

  private extract(corpus: Corpus, notIngested: NotIngested[]): Extraction[] {
    const seen = new Map<string, string>();
    const extractions: Extraction[] = [];
    for (const file of corpus.files) {
      try {
        const extraction = extractDocument({ path: file.path, markdown: file.text, namespace: this.reader.namespace });
        const first = seen.get(extraction.document.documentId);
        if (first !== undefined) {
          notIngested.push({ path: file.path, reason: `the same document id as ${first}, so it would overwrite that file's document` });
          continue;
        }
        seen.set(extraction.document.documentId, file.path);
        extractions.push(extraction);
      } catch (error) {
        notIngested.push({ path: file.path, reason: reasonOf(error) });
      }
    }
    return extractions;
  }

  private async listStored(pathPrefix?: string): Promise<DocumentSummary[]> {
    const found: DocumentSummary[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const page = (await this.queries.execute(
        new ListDocumentsQuery({ limit: PAGE, offset, ...(pathPrefix ? { pathPrefix } : {}) }),
      )) as DocumentListResult;
      found.push(...page.documents);
      if (offset + PAGE >= page.total) return found;
    }
  }

  /**
   * A folder retires what it no longer holds; a file retires only a document that used to be stored **under the same path with a
   * different id** (a changed `kind` changes the id, and leaving the old one would be two documents for one file).
   */
  private async retire(
    corpus: Corpus,
    extractions: readonly Extraction[],
    ingestedIds: ReadonlySet<string>,
    stored: readonly DocumentSummary[],
    notIngested: NotIngested[],
  ): Promise<RetiredDocument[]> {
    const scope = corpus.scope;
    const producedPaths = new Set(extractions.map(({ document }) => document.path));
    const protectedPaths = new Set(corpus.unreadable.map((entry) => entry.path));
    const underExcluded = (path: string) => corpus.excluded.some((entry) => path === entry.path || path.startsWith(`${entry.path}/`));
    const inScope = (path: string) =>
      scope.folder ? scope.path === '' || path.startsWith(`${scope.path}/`) : path === scope.path;

    const doomed = stored.filter((document) => {
      if (!inScope(document.path)) return false;
      if (ingestedIds.has(document.documentId)) return false;
      if (protectedPaths.has(document.path) || underExcluded(document.path)) return false;
      // A file's own document that failed to ingest this run is not "gone": keep it.
      if (notIngested.some((entry) => entry.path === document.path)) return false;
      // For a file, only a stale id at the path it just produced; for a folder, anything the run did not produce.
      return scope.folder ? true : producedPaths.has(document.path);
    });

    const retired: RetiredDocument[] = [];
    for (const document of doomed) {
      try {
        await this.commands.execute(new RemoveDocumentCommand(document.documentId));
        retired.push({ documentId: document.documentId, path: document.path });
      } catch (error) {
        notIngested.push({ path: document.path, reason: `could not be retired: ${reasonOf(error)}` });
      }
    }
    return retired;
  }

  private report(
    corpus: Corpus,
    extractions: readonly Extraction[],
    known: readonly KnownDocument[],
    counts: ReadonlyMap<DocumentKind, KindCounts>,
    retired: readonly RetiredDocument[],
    notIngested: readonly NotIngested[],
  ): IngestReport {
    const problems: Problem[] = extractions.flatMap((extraction) => [...extraction.problems, ...resolveEdges(extraction, known).problems]);
    const of = (...types: Problem['type'][]) => problems.filter((problem) => types.includes(problem.type));
    const total = (which: keyof KindCounts) => [...counts.values()].reduce((sum, row) => sum + row[which], 0);
    return {
      scope: corpus.scope,
      filesRead: corpus.files.length,
      added: total('added'),
      updated: total('updated'),
      unchanged: total('unchanged'),
      byKind: Object.fromEntries([...counts.entries()].sort(([a], [b]) => (a < b ? -1 : 1))),
      retired,
      notIngested,
      unreadable: corpus.unreadable,
      excluded: corpus.excluded,
      problems: {
        malformedFrontMatter: of('malformed-front-matter'),
        unknownKinds: of('unknown-kind'),
        invalidFacetNames: of('invalid-facet-name'),
        references: of('unresolved-reference', 'ambiguous-reference'),
        links: of('unresolved-link'),
      },
    };
  }
}
