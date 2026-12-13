import {
  openSchemaDatabase,
  readSchemaFile,
  type TypeDBLiteDatabase,
  typeQLiteValue,
  requiredRowString,
  isUniqueConstraintViolation,
  type EmbeddedDatabase,
  type StoreOpenResult,
  type TypeDBLiteRow,
} from '@typedblite/node-host';
// `SqliteEngine` is only a type here; `document-store-runtime.module.ts` constructs it.
import type { SqliteEngine } from '@typedblite/runtime';
import {
  assertCriteriaAreUsable,
  assertDocumentIsWellFormed,
  DEFAULT_LIST_LIMIT,
  DEFAULT_SEARCH_LIMIT,
  DocumentNotFoundError,
  type DocumentListCriteria,
  type DocumentListResult,
  type DocumentSummary,
  type DocumentUpdateOutcome,
  type DocumentSearchResult,
  DocumentRepository,
  DocumentStoreError,
  DuplicateDocumentError,
  OperationUnavailableError,
  facetFromAttribute,
  facetToAttribute,
  normaliseFacet,
  normaliseTag,
  normalised,
  type CompactionOptions,
  type CompactionOutcome,
  type DocumentKind,
  type DocumentSearchCriteria,
  type DocumentSearchHit,
  type DocumentWriteOutcome,
  type RevisedDocument,
  type StoredDocument,
  documentRevision,
} from '@typedblite/document-store-domain';

/**
 * Resolve the schema from either the source tree or `dist` — ADR-015 D3. A schema that resolves in
 * tests and not in the built binary is a failure this repository has already shipped once.
 */
export function readDocumentStoreSchema(): string {
  return readSchemaFile(import.meta.dirname, 'document-store.schema.typeqlite');
}

export interface OpenDocumentStoreOptions {
  readonly name?: string;
  readonly storagePath?: string;
  /**
   * Override the default engine (ADR-002 D1). 🔴 A caller that needs the **change log** — which is
   * where full-text search lives — supplies its own engine and keeps a reference to it.
   * The search path depends on exactly that, and the port stays two methods wide.
   */
  readonly engine?: EmbeddedDatabase;
}

/** FTS5 string literal: double-quoted, with any inner quote doubled. */
function quoted(term: string): string {
  return `"${term.replace(/"/g, '""')}"`;
}

/** The entity type, and therefore the prefix on every full-text hit's id. */
const ENTITY_TYPE = 'document';

/**
 * How far past the caller's limit the full-text half fetches before the structural half narrows it.
 * Slicing to the limit first would drop documents that satisfy both halves.
 */
const OVER_FETCH = 10;

/** Open a DocumentStore database with the schema applied, so no caller can forget the `define`. */
export async function openDocumentStore(
  options: OpenDocumentStoreOptions = {},
): Promise<StoreOpenResult> {
  return openSchemaDatabase(
    { name: options.name ?? 'document-store', storagePath: options.storagePath, engine: options.engine },
    readDocumentStoreSchema(),
  );
}

/**
 * DocumentStore on TypeDBLite.
 *
 * Every interpolation goes through `typeQLiteValue`, which throws on an object rather than writing
 * `"[object Object]"` — the defect ADR-015 D13 names, and one a `String()` at a call site would
 * quietly reintroduce. It matters more here than anywhere else in this repository: `doc-body` holds
 * whole Markdown files, full of quotes, backslashes, `$` and braces.
 */
export class TypeDBLiteDocumentRepository extends DocumentRepository {
  /**
   * 🔴 **The engine is a required argument, and may be `undefined` only on purpose.**
   *
   * `FullTextIndex` lives on `ChangeLog`, which lives on `SqliteEngine`, so a repository given only the database cannot
   * search. An engine with no change log (a TypeDB server, ADR-019 D7) is passed as `undefined`, written out by the caller,
   * and then `search` and `compact` **refuse by name** (`OperationUnavailableError`) rather than answering nothing:
   * *"quietly returning nothing"* is the exact failure mode this store was built to replace. Use `createDocumentStore`
   * for a local store and the question does not arise.
   */
  public constructor(
    private readonly database: TypeDBLiteDatabase,
    private readonly engine: SqliteEngine | undefined,
  ) {
    super();
  }

  /** The change log, or a refusal that names the operation: a store on a TypeDB server keeps none (ADR-019 D7). */
  private changeLog(operation: 'search' | 'compact'): SqliteEngine['changeLog'] {
    if (this.engine) return this.engine.changeLog;
    const what =
      operation === 'search'
        ? 'Full-text search needs a TypeDBLite store'
        : 'Compacting revision history needs a TypeDBLite store';
    throw new OperationUnavailableError(
      `${what}: this document store runs on a TypeDB server, which keeps no change log to ${
        operation === 'search' ? 'index' : 'compact'
      }. Reading, listing and writing documents work as usual.`,
    );
  }

  public async add(document: StoredDocument): Promise<DocumentWriteOutcome> {
    const clean = normalised(document);
    assertDocumentIsWellFormed(clean);

    // 🔴 The engine's own `[CNT9] Constraint '@unique' has been violated` reached a caller as a
    // generic `HANDLER_FAILURE`, so a duplicate was indistinguishable from a broken store by
    // anything except its message. `isUniqueConstraintViolation` already existed for exactly this —
    // other stores use it — and this store should have used it from the start.
    try {
      return await this.database.execute(this.insertQuery(clean, documentRevision(clean)));
    } catch (error) {
      if (isUniqueConstraintViolation(error, 'doc-id')) {
        throw new DuplicateDocumentError(clean.documentId);
      }
      throw error;
    }
  }

  /** The write of one document's row. `protected` so a spec can break it and watch what `update` leaves behind. */
  protected insertQuery(clean: StoredDocument, revision: string): string {
    const facets = clean.facets
      .map((facet) => `\n        has doc-facet ${typeQLiteValue(facetToAttribute(facet))},`)
      .join('');
    const tags = clean.tags
      .map((tag) => `\n        has doc-tag ${typeQLiteValue(tag)},`)
      .join('');

    return `
      insert $d isa document,
        has doc-id ${typeQLiteValue(clean.documentId)},
        has doc-title ${typeQLiteValue(clean.title)},
        has doc-kind ${typeQLiteValue(clean.kind)},
        has doc-path ${typeQLiteValue(clean.path)},${facets}${tags}
        has doc-revision ${typeQLiteValue(revision)},
        has doc-body ${typeQLiteValue(clean.body)};
    `;
  }

  /**
   * 🔴 **Delete and insert inside one `database.transaction`, because outside one a failure between them loses the document.**
   * Measured in Phase 02: the same kill with no transaction left 0 documents; inside one it left the old content.
   *
   * Identical content writes nothing and answers the revision it already has (or none, for a document stored before revisions
   * existed: its next *changed* write is `1-…`, ADR-016 D12). The comparison is of digests over the content with no parent, so
   * it is the same question the revision itself answers.
   */
  public async update(document: StoredDocument): Promise<DocumentUpdateOutcome> {
    const clean = normalised(document);
    assertDocumentIsWellFormed(clean);
    const current = await this.get(clean.documentId);
    if (!current) throw new DocumentNotFoundError(clean.documentId);
    if (documentRevision(current) === documentRevision(clean)) {
      return { changed: false, ...(current.revision ? { revision: current.revision } : {}) };
    }
    const revision = documentRevision(clean, current.revision);
    await this.database.transaction(async (tx) => {
      await tx.execute(`
        match $d isa document, has doc-id ${typeQLiteValue(clean.documentId)};
        delete $d;
      `);
      await tx.execute(this.insertQuery(clean, revision));
    });
    return { changed: true, revision };
  }

  /** Everything but the body, in id order. Facets and revision are read for the page only, not for every match. */
  public async list(criteria: DocumentListCriteria): Promise<DocumentListResult> {
    const limit = criteria.limit ?? DEFAULT_LIST_LIMIT;
    const offset = criteria.offset ?? 0;
    if (!Number.isInteger(limit) || limit <= 0) {
      throw new DocumentStoreError(`List limit must be a positive whole number; received ${limit}.`);
    }
    if (!Number.isInteger(offset) || offset < 0) {
      throw new DocumentStoreError(`List offset must be zero or a positive whole number; received ${offset}.`);
    }
    const kind = criteria.kind ? `\n        has doc-kind ${typeQLiteValue(criteria.kind)},` : '';
    const result = await this.database.query(`
      match $d isa document,${kind}
        has doc-id $id,
        has doc-title $title,
        has doc-kind $kind,
        has doc-path $path;
      select $id, $title, $kind, $path;
    `);
    const prefix = criteria.pathPrefix;
    const matched = result.rows
      .map((row: TypeDBLiteRow) => ({
        documentId: requiredRowString(row, 'id'),
        title: requiredRowString(row, 'title'),
        kind: requiredRowString(row, 'kind') as DocumentKind,
        path: requiredRowString(row, 'path'),
      }))
      .filter((row) => prefix === undefined || row.path.startsWith(prefix))
      .sort((a, b) => (a.documentId < b.documentId ? -1 : a.documentId > b.documentId ? 1 : 0));
    const documents: DocumentSummary[] = [];
    for (const row of matched.slice(offset, offset + limit)) {
      const revision = await this.revisionOf(row.documentId);
      documents.push({
        ...row,
        facets: (await this.repeated(row.documentId, 'doc-facet')).map(facetFromAttribute),
        ...(revision ? { revision } : {}),
      });
    }
    return { documents, total: matched.length, limit, offset };
  }

  /**
   * 🔴 **Three queries, not one, and that is forced by the model rather than chosen.**
   *
   * `facets` and `tags` are *repeated* attributes, so a single match asking for `has doc-facet $f`
   * returns one row per facet — and **zero rows for a document that has none**. Folding them into
   * the base match would make every document without facets look absent, which is 158 of the 225
   * in this corpus: the normal case, silently reported as missing.
   */
  public async get(documentId: string): Promise<RevisedDocument | undefined> {
    const base = await this.database.query(`
      match $d isa document,
        has doc-id ${typeQLiteValue(documentId)},
        has doc-title $title,
        has doc-kind $kind,
        has doc-path $path,
        has doc-body $body;
      select $title, $kind, $path, $body;
    `);
    const row = base.rows[0];
    if (!row) return undefined;

    const revision = await this.revisionOf(documentId);
    return {
      documentId,
      title: requiredRowString(row, 'title'),
      kind: requiredRowString(row, 'kind') as DocumentKind,
      path: requiredRowString(row, 'path'),
      body: requiredRowString(row, 'body'),
      facets: (await this.repeated(documentId, 'doc-facet')).map(facetFromAttribute),
      tags: await this.repeated(documentId, 'doc-tag'),
      ...(revision ? { revision } : {}),
    };
  }


  /**
   * 🔴 **Two paths, deliberately, because the index cannot answer both**.
   *
   * `FullTextIndex` builds its `tags` column from attributes matching `/(^|-)tags?$/` — `doc-tag`
   * matches and is indexed for free. **`doc-facet` does not**, so a facet is answered by exact
   * TypeQLite match rather than by pretending FTS5 can do it. Asking FTS5 for `text:status:accepted`
   * would tokenise the colon away and match any document *mentioning* either word, which returns
   * rows and answers a different question.
   *
   * The two are intersected. Where full text was involved the hit carries its BM25 rank; where the
   * match was structural only, `rank` is `undefined` rather than a fabricated zero.
   */
  public async search(
    criteria: DocumentSearchCriteria,
  ): Promise<DocumentSearchResult> {
    assertCriteriaAreUsable(criteria);
    const limit = criteria.limit ?? DEFAULT_SEARCH_LIMIT;
    // Refused before either half runs: a structural answer alone would look like a full search that found less.
    const changeLog = this.changeLog('search');

    const textual = this.textualIds(criteria, changeLog);
    const structural = await this.structuralIds(criteria);

    let ids: string[];
    if (textual && structural) {
      // Intersection, and in the ranked order — an intersection that lost the ranking would be a
      // filter pretending to be a search.
      ids = [...textual.keys()].filter((id) => structural.has(id));
    } else if (textual) {
      ids = [...textual.keys()];
    } else {
      ids = [...(structural ?? new Set<string>())];
    }

    const hits: DocumentSearchHit[] = [];
    for (const documentId of ids.slice(0, limit)) {
      const summary = await this.summaryOf(documentId);
      if (!summary) continue;
      const rank = textual?.get(documentId);
      hits.push(rank === undefined ? summary : { ...summary, rank });
    }
    // 🔴 `total` is counted before `slice`, and it is the whole point of the change: a caller that
    // gets back exactly `limit` hits cannot otherwise tell a complete answer from the first page of
    // a longer one. `hits.length` can be *below* `total` for a second reason too — `summaryOf`
    // returning nothing for an id the index still holds — and that is deliberately not separated
    // out here, because both mean the same thing to the caller: you were not shown everything.
    return { hits, total: ids.length, limit };
  }

  /**
   * The FTS5 half, or `undefined` when the caller asked nothing full-text.
   *
   * 🔴 An entity id is `<type>/<key value>` (`canonical.ts`) — never `thing.iid`, which is
   * `last_insert_rowid()` and would make two nodes call unrelated things the same. So a hit on this
   * store reads `document/notes:…`, and the prefix is stripped rather than assumed away.
   */
  private textualIds(
    criteria: DocumentSearchCriteria,
    changeLog: SqliteEngine['changeLog'],
  ): Map<string, number> | undefined {
    const clauses: string[] = [];
    // 🔴 **Every term quoted, for the reason the `tags` clause below already gave.** This
    // interpolated the caller's string raw, so `load-bearing` reached FTS5 as a column reference and
    // came back `no such column: bearing` — an error naming neither the query nor the term. The fix
    // was known and written down one loop further on, and applied to one of two adjacent branches;
    // that asymmetry is what made a hyphenated search error.
    //
    // ⚠️ **Split on whitespace and quote each term, rather than quoting the whole string.** Quoting
    // it whole would turn every multi-word search into a phrase query — a silent narrowing that no
    // caller asked for and no error would report. Quoting per term leaves FTS5's implicit AND
    // between them exactly as it was.
    //
    // 🔴 **This makes every term literal, which would have silently swallowed the fuzzy-syntax
    // error `known limits` pins.** `replication~2` used to fail because FTS5 could not parse it, and
    // quoting removes that parse. The refusal is therefore no longer a side effect: it moved to
    // `assertNoLuceneSyntax` in the domain, is checked before this runs, and names the operator.
    // Either the caller's text is data or it is syntax — it is now data, and the two exceptions are
    // enumerated rather than left to whether a parser happens to trip.
    const text = criteria.text?.trim();
    if (text) {
      clauses.push(`text:(${text.split(/\s+/).map(quoted).join(' ')})`);
    }
    for (const tag of criteria.tags ?? []) {
      // 🔴 Quoted, because FTS5 reads a bare hyphen as syntax, not as a character. `no-such-tag`
      // parses as a column reference and fails with `no such column: such` — an error that names
      // neither the tag nor the query. Every tag in this corpus is hyphenated.
      clauses.push(`tags:${quoted(normaliseTag(tag))}`);
    }
    if (clauses.length === 0) return undefined;

    const hits = changeLog.fullText.search(
      clauses.join(' AND '),
      // Over-fetch, because the structural half narrows afterwards. Slicing to the caller's limit
      // before intersecting would drop matches that satisfy both.
      (criteria.limit ?? DEFAULT_SEARCH_LIMIT) * OVER_FETCH,
    );

    const ids = new Map<string, number>();
    for (const hit of hits) {
      if (!hit.entityId.startsWith(`${ENTITY_TYPE}/`)) continue;
      ids.set(hit.entityId.slice(ENTITY_TYPE.length + 1), hit.rank);
    }
    return ids;
  }

  /** The TypeQLite half — kind and facets — or `undefined` when the caller asked neither. */
  private async structuralIds(
    criteria: DocumentSearchCriteria,
  ): Promise<Set<string> | undefined> {
    const facets = (criteria.facets ?? []).map(normaliseFacet);
    if (!criteria.kind && facets.length === 0) return undefined;

    const patterns = [
      criteria.kind ? `        has doc-kind ${typeQLiteValue(criteria.kind)},` : '',
      ...facets.map(
        (facet) => `        has doc-facet ${typeQLiteValue(facetToAttribute(facet))},`,
      ),
    ].filter(Boolean);

    const result = await this.database.query(`
      match $d isa document,
${patterns.join('\n')}
        has doc-id $id;
      select $id;
    `);
    return new Set(
      result.rows.map((row: TypeDBLiteRow) => requiredRowString(row, 'id')),
    );
  }

  private async summaryOf(
    documentId: string,
  ): Promise<DocumentSearchHit | undefined> {
    const result = await this.database.query(`
      match $d isa document,
        has doc-id ${typeQLiteValue(documentId)},
        has doc-title $title,
        has doc-kind $kind,
        has doc-path $path;
      select $title, $kind, $path;
    `);
    const row = result.rows[0];
    if (!row) return undefined;
    const revision = await this.revisionOf(documentId);
    return {
      documentId,
      title: requiredRowString(row, 'title'),
      kind: requiredRowString(row, 'kind') as DocumentKind,
      path: requiredRowString(row, 'path'),
      ...(revision ? { revision } : {}),
    };
  }

  /**
   * 🔴 **Its own query, because the attribute is optional.** A match that asked for `has doc-revision`
   * alongside the rest would return no row at all for a document written before revisions — the
   * same trap `get` documents for facets, here with the whole document going missing.
   */
  private async revisionOf(documentId: string): Promise<string | undefined> {
    return (await this.repeated(documentId, 'doc-revision'))[0];
  }

  /** Removing something absent is a no-op — a re-ingest has no reason to know what it has seen. */
  public async remove(documentId: string): Promise<void> {
    await this.database.execute(`
      match $d isa document, has doc-id ${typeQLiteValue(documentId)};
      delete $d;
    `);
  }

  /**
   * Reclaim revision history — see `DocumentRepository.compact`.
   *
   * 🔴 **The guarantee lives in `ChangeLog.compact`, not here.** Every leaf survives, so the winner
   * and every conflicting loser remain readable and `conflictsOf` keeps meaning what ADR-003
   * D4 says it means. This method's own job is the two things the engine deliberately does
   * not decide: whether to pay for a whole-file `VACUUM`, and reporting in the domain's words.
   */
  public async compact(
    options: CompactionOptions = {},
  ): Promise<CompactionOutcome> {
    const changeLog = this.changeLog('compact');
    const report = changeLog.compact(
      options.keepAncestors === undefined
        ? {}
        : { keepAncestors: options.keepAncestors },
    );
    // 🔴 After the transaction, never inside one — SQLite refuses `VACUUM` in a transaction, and
    // `compact` has already committed by the time it returns.
    if (options.reclaim) changeLog.vacuum();
    return {
      documents: report.entities,
      revisionsBefore: report.revisionsBefore,
      revisionsAfter: report.revisionsAfter,
      removed: report.removed,
      bytesReclaimed: report.bytesReclaimed,
      reclaimed: options.reclaim === true,
    };
  }

  /** One row per value, or none. Sorted, so a round trip is comparable rather than merely equal. */
  private async repeated(
    documentId: string,
    attribute: 'doc-facet' | 'doc-tag' | 'doc-revision',
  ): Promise<readonly string[]> {
    const result = await this.database.query(`
      match $d isa document,
        has doc-id ${typeQLiteValue(documentId)},
        has ${attribute} $value;
      select $value;
    `);
    return result.rows
      .map((row: TypeDBLiteRow) => requiredRowString(row, 'value'))
      .sort();
  }
}

/**
 * A document store with search — the way to construct one.
 *
 * The engine is created here and handed to **both** halves: `TypeDBLiteDatabase` writes through it, and
 * the repository reads `changeLog.fullText` off it. `TypeDBLiteDatabase.open` would otherwise construct
 * an engine internally that nobody else can reach, which is why a caller that needs the change log
 * has to supply its own (ADR-002's boundary, unchanged).
 */
export async function createDocumentStore(
  options: OpenDocumentStoreOptions & { readonly engine: SqliteEngine },
): Promise<{
  readonly database: TypeDBLiteDatabase;
  readonly engine: SqliteEngine;
  readonly repository: TypeDBLiteDocumentRepository;
  readonly report: StoreOpenResult['report'];
}> {
  const { database, report } = await openDocumentStore(options);
  return {
    database,
    engine: options.engine,
    repository: new TypeDBLiteDocumentRepository(database, options.engine),
    report,
  };
}
