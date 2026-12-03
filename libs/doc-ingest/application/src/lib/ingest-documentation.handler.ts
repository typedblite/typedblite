import { Inject } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler, QueryBus } from '@nestjs/cqrs';
import {
  extractDocument,
  resolveEdges,
  type DocumentFacet,
  type DocumentKind,
  type Edge,
  type Extraction,
  type KnownDocument,
  type Problem,
  type ResolvedEdges,
} from '@typedblite/doc-ingest-domain';
import {
  AddDocumentCommand,
  GetDocumentQuery,
  ListDocumentsQuery,
  RemoveDocumentCommand,
  UpdateDocumentCommand,
} from '@typedblite/document-store-application';
import {
  ConnectNodesCommand,
  CreateGraphCommand,
  DeleteEdgeCommand,
  DeleteNodeCommand,
  GetGraphQuery,
  AddNodeCommand,
  ListEdgesQuery,
  ListNodesQuery,
  UpdateNodeCommand,
} from '@typedblite/graph-store-application';
import type { Graph, GraphEdge, GraphNode } from '@typedblite/graph-store-domain';
import { documentRevision, type DocumentListResult, type DocumentSummary, type RevisedDocument } from '@typedblite/document-store-domain';

import { CorpusReader, type Corpus } from './corpus-reader.js';
import { IngestDocumentationCommand } from './doc-ingest-messages.js';
import type { EdgeCounts, IngestReport, KindCounts, NodeCounts, NotIngested, RetiredDocument } from './ingest-report.js';

const PAGE = 500;

/** The facets as one comparable string: a set, so order and repeats never make a node look changed. */
const facetKey = (facets: readonly DocumentFacet[] | undefined): string =>
  [...new Set((facets ?? []).map((facet) => `${facet.name}:${facet.value}`))].sort().join('\n');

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

    // Resolved once, and used for the edges and for the report's problems, so the two cannot disagree.
    const resolved = new Map<string, ResolvedEdges>(extractions.map((extraction) => [extraction.document.documentId, resolveEdges(extraction, known)]));

    const graph = await this.project(extractions.filter(({ document }) => ingestedIds.has(document.documentId)), resolved, retired, notIngested);

    return this.report(corpus, extractions, resolved, counts, retired, notIngested, graph);
  }

  /**
   * The graph is a projection of the documents (ADR-016 D7, D9): **documents first, then nodes, then edges**, so a target exists
   * before an edge names it. Everything is compared with what the graph already holds and **only a difference is written**, so a
   * second run writes nothing, and a run killed part-way is finished by the next one (every step is idempotent).
   *
   * - A retired document's node goes, and with it every edge touching it (`graph.node.delete` cascades).
   * - A node is added, or updated in place when its label, facets or revision differ from its document's, or left alone.
   * - A document's **outgoing** edges are rebuilt: the ones its text draws and the graph lacks are connected, the ones the graph has
   *   and the text no longer draws are deleted. Incoming edges belong to the other documents and are not touched.
   * - An edge to a document that has no node yet (stored by an ingest from before the graph, or by hand) gets that node first, from
   *   the stored document, so an edge never names a node the graph lacks.
   */
  private async project(
    ingested: readonly Extraction[],
    resolved: ReadonlyMap<string, ResolvedEdges>,
    retired: readonly RetiredDocument[],
    notIngested: NotIngested[],
  ): Promise<{ graph: string; nodes: NodeCounts; edges: EdgeCounts }> {
    const graphId = `${this.reader.namespace}:documentation`;
    const nodes = { added: 0, updated: 0, unchanged: 0, removed: 0 };
    const edges = { added: 0, removed: 0, unchanged: 0 };

    const existingGraph = (await this.queries.execute(new GetGraphQuery(graphId))) as Graph | undefined;
    if (!existingGraph) await this.commands.execute(new CreateGraphCommand({ graphId, graphName: 'Documentation' }));

    const heldNodes = new Map(((await this.queries.execute(new ListNodesQuery(graphId))) as readonly GraphNode[]).map((node) => [node.nodeId, node]));
    let heldEdges = [...((await this.queries.execute(new ListEdgesQuery(graphId))) as readonly GraphEdge[])];

    for (const { documentId, path } of retired) {
      try {
        if (heldNodes.has(documentId)) {
          await this.commands.execute(new DeleteNodeCommand(documentId));
          nodes.removed += 1;
          heldNodes.delete(documentId);
          heldEdges = heldEdges.filter((edge) => edge.sourceNodeId !== documentId && edge.targetNodeId !== documentId);
        }
      } catch (error) {
        notIngested.push({ path, reason: `its node could not be removed: ${reasonOf(error)}` });
      }
    }

    // The revisions as the store now holds them, read once after every document write.
    const stored = new Map((await this.listStored()).map((document) => [document.documentId, document]));
    const nodeFor = (documentId: string): GraphNode | undefined => {
      const document = stored.get(documentId);
      if (!document) return undefined;
      return {
        nodeId: documentId,
        graphId,
        label: document.title,
        facets: document.facets,
        ...(document.revision ? { revision: document.revision } : {}),
      };
    };
    const sync = async (documentId: string, path: string): Promise<boolean> => {
      const wanted = nodeFor(documentId);
      if (!wanted) return false;
      const held = heldNodes.get(documentId);
      try {
        if (!held) {
          await this.commands.execute(new AddNodeCommand(wanted));
          nodes.added += 1;
        } else if (held.label !== wanted.label || held.revision !== wanted.revision || facetKey(held.facets) !== facetKey(wanted.facets)) {
          await this.commands.execute(new UpdateNodeCommand(wanted));
          nodes.updated += 1;
        } else {
          nodes.unchanged += 1;
          return true;
        }
        heldNodes.set(documentId, wanted);
        return true;
      } catch (error) {
        notIngested.push({ path, reason: `its node could not be written: ${reasonOf(error)}` });
        return false;
      }
    };

    const projected = new Set<string>();
    for (const { document } of ingested) {
      if (await sync(document.documentId, document.path)) projected.add(document.documentId);
    }

    for (const { document } of ingested) {
      if (!projected.has(document.documentId)) continue;
      const wanted: readonly Edge[] = resolved.get(document.documentId)?.edges ?? [];
      const outgoing = heldEdges.filter((edge) => edge.sourceNodeId === document.documentId);
      const wantedIds = new Set(wanted.map((edge) => edge.id));
      try {
        for (const edge of outgoing) {
          if (wantedIds.has(edge.edgeId)) continue;
          await this.commands.execute(new DeleteEdgeCommand(edge.edgeId));
          edges.removed += 1;
          heldEdges = heldEdges.filter((held) => held.edgeId !== edge.edgeId);
        }
        const heldIds = new Set(outgoing.map((edge) => edge.edgeId));
        for (const edge of wanted) {
          if (heldIds.has(edge.id)) {
            edges.unchanged += 1;
            continue;
          }
          if (!heldNodes.has(edge.to) && !(await sync(edge.to, document.path))) continue;
          await this.commands.execute(new ConnectNodesCommand({ edgeId: edge.id, sourceNodeId: edge.from, targetNodeId: edge.to, label: edge.label }));
          edges.added += 1;
          heldEdges.push({ edgeId: edge.id, sourceNodeId: edge.from, targetNodeId: edge.to, label: edge.label });
        }
      } catch (error) {
        notIngested.push({ path: document.path, reason: `its edges could not be written: ${reasonOf(error)}` });
      }
    }
    return { graph: graphId, nodes, edges };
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
    resolved: ReadonlyMap<string, ResolvedEdges>,
    counts: ReadonlyMap<DocumentKind, KindCounts>,
    retired: readonly RetiredDocument[],
    notIngested: readonly NotIngested[],
    graph: { graph: string; nodes: NodeCounts; edges: EdgeCounts },
  ): IngestReport {
    const problems: Problem[] = extractions.flatMap((extraction) => [
      ...extraction.problems,
      ...(resolved.get(extraction.document.documentId)?.problems ?? []),
    ]);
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
      graph: graph.graph,
      nodes: graph.nodes,
      edges: graph.edges,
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
