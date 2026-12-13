import type { ExecutionDiagnostic } from '@typedblite/persistence-domain';

/**
 * The DocumentStore bounded context's model.
 *
 * 🔴 **Generic, and the discipline is the point.** Its first consumer is this repository's own
 * documentation, which is exactly why nothing here may learn what an ADR is. The corpus survey found
 * **158 of 225 documents carry no structured fields at all** — a model with `status`, `date` and
 * `deciders` as attributes fits the 26 ADRs and fails the rest.
 */

/**
 * The kinds seen in the corpus survey. `note` is the escape hatch, not a default.
 *
 * `review` (2026-09-11): a code-review artifact with findings, ingested from a tool's review directory
 * so the findings are searchable when troubleshooting — the file is not a document under `docs/`
 * and is never one (it names the SHA it reviewed; committing it would change that SHA).
 */
export type DocumentKind =
  | 'adr'
  | 'standard'
  | 'feature'
  | 'checklist'
  | 'summary'
  | 'initiative'
  | 'content'
  | 'vision'
  | 'review'
  | 'memory'
  | 'note';

/** One piece of optional metadata, stored as `name:value`. */
export interface DocumentFacet {
  readonly name: string;
  readonly value: string;
}

/**
 * 🔴 **`StoredDocument`, not `Document`.**
 *
 * `dom` is in `tsconfig.base.json`'s `lib`, so a domain type called `Document` shadows the global
 * one — and an un-imported `Document` in a spec resolves silently to the DOM type instead of
 * failing to compile. A name collision that type-checks is worse than one that does not.
 */
export interface StoredDocument {
  /** `<project>:<local-id>` — the `@key`, and the identity replication agrees on. */
  readonly documentId: string;
  readonly title: string;
  readonly kind: DocumentKind;
  /** 🔴 Repository-relative path. **Path is data**, not provenance. */
  readonly path: string;
  readonly body: string;
  /** Zero or more. Empty is the normal case — 158 of 225 documents have none. */
  readonly facets: readonly DocumentFacet[];
  readonly tags: readonly string[];
}

/**
 * A document as read back: the input, plus the revision the store calculated for it.
 *
 * 🔴 **A separate type from `StoredDocument`, so the input cannot carry one.** `revision` is optional
 * because a document written before revisions existed has none until its next changed write (ADR-016
 * D12). It is not a facet and not a search criterion.
 */
export interface RevisedDocument extends StoredDocument {
  readonly revision?: string;
}

/** What `update` answers: the revision the document now has (none if an old, unrevised document was left alone), and whether the write changed anything. */
export interface DocumentUpdateOutcome {
  readonly revision?: string;
  /** `false` when the content was identical, so nothing was written and the revision is the existing one. */
  readonly changed: boolean;
}

/** One row of a listing: everything but the body, which is what makes a listing cheap enough to page. */
export interface DocumentSummary {
  readonly documentId: string;
  readonly title: string;
  readonly kind: DocumentKind;
  readonly path: string;
  readonly revision?: string;
  readonly facets: readonly DocumentFacet[];
}

/** Every field is optional: unlike `search`, listing with nothing set is the whole corpus, paged. */
export interface DocumentListCriteria {
  readonly kind?: DocumentKind;
  /** Documents whose path starts with this, e.g. `docs/planning/` to retire a folder. */
  readonly pathPrefix?: string;
  readonly limit?: number;
  /** How many documents to skip, in id order. */
  readonly offset?: number;
}

export const DEFAULT_LIST_LIMIT = 100;

export interface DocumentListResult {
  readonly documents: readonly DocumentSummary[];
  /** Everything the criteria matched, before `limit` and `offset`. */
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

export interface DocumentWriteOutcome {
  readonly diagnostics: readonly ExecutionDiagnostic[];
}

/**
 * What to look for.
 *
 * 🔴 **Every field is optional and they compose by intersection.** Criteria with nothing set is a
 * caller error rather than "everything": a search that silently returns the whole corpus is the
 * kind of result nobody checks.
 */
export interface DocumentSearchCriteria {
  /** FTS5 query over the document's text. Prefix is `term*`. */
  readonly text?: string;
  readonly kind?: DocumentKind;
  /** Every tag must be present. */
  readonly tags?: readonly string[];
  /** Every facet must match exactly, name **and** value. */
  readonly facets?: readonly DocumentFacet[];
  readonly limit?: number;
}

export interface DocumentSearchHit {
  readonly documentId: string;
  readonly title: string;
  readonly kind: DocumentKind;
  readonly path: string;
  /** The store's calculation over the content; absent on a document written before revisions. */
  readonly revision?: string;
  /** BM25 score where full text was involved, `undefined` where the match was structural only. */
  readonly rank?: number;
}

export const DEFAULT_SEARCH_LIMIT = 50;

/**
 * What a search answered, and whether it answered all of it.
 *
 * 🔴 **A bare array cannot say "there are more", and that silence cost a day.** The corpus crossed
 * 50 accepted ADRs the moment ADR-051 was accepted, and `status:accepted` began returning 50 of 51
 * with nothing in the response to distinguish that from a complete answer. It went unnoticed
 * because a full page of correct hits is the most convincing possible wrong answer.
 *
 * ⚠️ **This is the same rule as a report that says how much it scanned.** A bare `0 findings` cannot
 * read as clean unless it also says how many files it looked at, and a digest over 0 files must be
 * refused because an empty set hashes stably and every comparison would pass. *Not all of it* and
 * *all of it* are different outcomes, and only a field distinguishes them.
 *
 * 🔴 **The default is not the problem and raising it is not the fix.** A page size is reasonable;
 * a page that cannot be recognised as one is not. `total` is what the criteria actually matched,
 * before `limit` was applied.
 */
export interface DocumentSearchResult {
  readonly hits: readonly DocumentSearchHit[];
  /** Everything the criteria matched, before `limit`. `hits.length` when nothing was cut. */
  readonly total: number;
  /** The limit actually applied — the caller's, or `DEFAULT_SEARCH_LIMIT` when it gave none. */
  readonly limit: number;
}

/** Did this result leave matches unreturned? The question a caller must be able to ask. */
export const isTruncated = (result: DocumentSearchResult): boolean =>
  result.total > result.hits.length;

export function assertCriteriaAreUsable(criteria: DocumentSearchCriteria): void {
  const asked =
    Boolean(criteria.text?.trim()) ||
    Boolean(criteria.kind) ||
    (criteria.tags?.length ?? 0) > 0 ||
    (criteria.facets?.length ?? 0) > 0;
  if (!asked) {
    throw new DocumentStoreError(
      'Search needs at least one of: text, kind, tags, facets. ' +
        'Empty criteria would return the whole corpus, which is never what a caller meant.',
    );
  }
  if (criteria.limit !== undefined && criteria.limit <= 0) {
    throw new DocumentStoreError(
      `Search limit must be positive; received ${criteria.limit}.`,
    );
  }
  assertNoLuceneSyntax(criteria.text);
}

/**
 * Query syntaxes this engine does not have, refused by name.
 *
 * 🔴 **This is policy, and it lives here because it stopped being a side effect.** Fuzzy syntax used
 * to fail on its own: the caller's text reached FTS5 unquoted, FTS5 could not parse `~`, and the
 * resulting error was recorded as a *known limit* — the better of two failures, because a silent
 * zero-row answer would have looked like a real "no matches".
 *
 * 🔴 **Quoting the text, so a hyphenated search stops erroring, removes that
 * parse.** A hyphen is an ordinary character in ordinary prose — this corpus is full of
 * `load-bearing` and `read-only` — and leaving the text unquoted so that `~` keeps erroring means
 * every hyphenated search errors too. Either the caller's text is data or it is syntax, and it
 * cannot be both.
 *
 * So the refusal becomes **deliberate rather than incidental**: the two Lucene-isms are named and
 * checked here, and everything else is quoted and searched literally. That is the shape ADR-045
 * argues for — a question with exactly one right answer, decided by a rule rather than left to
 * whether a parser happens to trip.
 *
 * ⚠️ **The list is narrow on purpose.** `~` and `^` are the two operators a person actually types
 * out of Lucene habit. Growing this into a general FTS5 validator would re-import the problem from
 * the other side: every character it failed to anticipate becomes a false refusal.
 */
const LUCENE_ONLY_SYNTAX: ReadonlyArray<{ readonly pattern: RegExp; readonly name: string }> = [
  { pattern: /~\d*(?:\.\d+)?/, name: 'fuzzy or proximity (`~`)' },
  { pattern: /\^\d*(?:\.\d+)?/, name: 'term boost (`^`)' },
];

export function assertNoLuceneSyntax(text: string | undefined): void {
  const trimmed = text?.trim();
  if (!trimmed) return;
  for (const { pattern, name } of LUCENE_ONLY_SYNTAX) {
    if (pattern.test(trimmed)) {
      throw new DocumentStoreError(
        `Search text uses Lucene ${name}, which this engine does not have. ` +
          'Remove it and search for the terms literally — every other character, hyphens included, ' +
          'is treated as part of the term rather than as syntax.',
      );
    }
  }
}

/** The port. Infrastructure implements it; nothing here knows about SQLite or TypeQLite. */
export abstract class DocumentRepository {
  abstract add(document: StoredDocument): Promise<DocumentWriteOutcome>;
  abstract get(documentId: string): Promise<RevisedDocument | undefined>;
  /**
   * Replace a stored document's content in **one transaction** and store its next revision. Never partly: a failure leaves the
   * old content, and so does a process killed part-way (measured, Phase 02). Identical content writes nothing. Refuses an id
   * nothing holds with `DocumentNotFoundError`.
   */
  abstract update(document: StoredDocument): Promise<DocumentUpdateOutcome>;
  /** Page through documents without their bodies, in id order. */
  abstract list(criteria: DocumentListCriteria): Promise<DocumentListResult>;
  abstract search(
    criteria: DocumentSearchCriteria,
  ): Promise<DocumentSearchResult>;
  /**
   * Remove a document, so it can be added again.
   *
   * 🔴 **`add` still refuses a duplicate `doc-id`**, and that is deliberate: `@key` is a real
   * constraint and silently overwriting on `add` would make it a suggestion. Re-ingesting a corpus
   * that changes daily is `remove` then `add`, which says out loud that the old revision is being
   * replaced. Removing something absent is a no-op, not an error — a caller re-ingesting has no
   * reason to know which documents it has seen before.
   */
  abstract remove(documentId: string): Promise<void>;

  /**
   * Drop revision history the store cannot read back, and report what went.
   *
   * 🔴 **On the port rather than hidden in the adapter, because it has a domain guarantee to keep.**
   * ADR-003 D4 requires losing revisions to stay *enumerable*, so "reclaim space" is not a private
   * storage detail — it is an operation that must be shown not to lose data. A caller is entitled
   * to ask for it and to be told what it cost.
   */
  abstract compact(options?: CompactionOptions): Promise<CompactionOutcome>;
}

export interface CompactionOptions {
  /** Non-leaf revisions retained per document, most recent first. Default 0 — leaves only. */
  readonly keepAncestors?: number;
  /** Return freed pages to the filesystem afterwards. Rewrites the whole file, so it is opt-in. */
  readonly reclaim?: boolean;
}

export interface CompactionOutcome {
  readonly documents: number;
  readonly revisionsBefore: number;
  readonly revisionsAfter: number;
  readonly removed: number;
  /** Bytes of revision *state* dropped — not the change in file size unless `reclaim` was set. */
  readonly bytesReclaimed: number;
  readonly reclaimed: boolean;
}

/**
 * The tool exit code a transport reports when an operation was **refused** rather than broken.
 *
 * 🔴 The value is `TOOL_EXIT_CODES.conflict`, duplicated rather than imported: this is a `type:domain`
 * package, and depending on the tooling runtime to name a number would point the dependency the
 * wrong way. `CqrsToolRuntime` reads `error.exitCode` when an error carries one, and defaults to
 * `failure` when it does not — so this is the domain saying "refused", not the domain knowing about
 * transports.
 */
const REFUSED = 3;

export class DocumentStoreError extends Error {
  public constructor(
    message: string,
    /** Reported as `error.code`, so a caller can branch on it rather than on the message. */
    public readonly code = 'document-store-error',
    /** Omitted unless the domain knows the operation was refused rather than broken. */
    public readonly exitCode?: number,
  ) {
    super(message);
    this.name = 'DocumentStoreError';
  }
}

/** `update` names an id nothing holds. Refused rather than treated as an add: a caller that meant to change something and typed the wrong id must hear it. */
export class DocumentNotFoundError extends DocumentStoreError {
  public constructor(documentId: string) {
    super(
      `No document with id "${documentId}" is stored, so there is nothing to update. Use document.add to create it.`,
      'document-not-found',
      REFUSED,
    );
    this.name = 'DocumentNotFoundError';
  }
}

/** A document already holds this id. `@key` is a real constraint, so `add` refuses rather than overwrites. */
export class DuplicateDocumentError extends DocumentStoreError {
  public constructor(documentId: string) {
    super(
      `A document with id "${documentId}" already exists. \`add\` refuses a duplicate because ` +
        '`@key` is a real constraint; remove it first if you mean to replace that revision.',
      'duplicate-document',
      REFUSED,
    );
    this.name = 'DuplicateDocumentError';
  }
}

/**
 * The store cannot do this operation at all, as it is composed: a document store on a TypeDB server has no change log, so it
 * cannot search full text or compact revision history (ADR-019 D7). Refused by name, so a caller never reads an empty answer as
 * "nothing matched".
 */
export class OperationUnavailableError extends DocumentStoreError {
  public constructor(message: string) {
    super(message, 'operation-unavailable', REFUSED);
    this.name = 'OperationUnavailableError';
  }
}

/** The namespace used where a caller names no project: a library user without a project marker. */
export const ID_NAMESPACE = 'default';

/**
 * `<project>:<local-id>` — `docs:adr-001-…` in one project, `notes:planning/…` in another.
 *
 * 🔴 The namespace exists so federation stays possible. Two projects that number their ADRs
 * `adr-<NNN>-<slug>` with no project prefix collide by number. Merging the two corpora is out of
 * scope and may never happen — an id scheme that **forecloses** it would be a decision made by
 * accident.
 *
 * 🔴 **The namespace is the project the marker names, never a constant.** A constant would give
 * every project's documents one shared identity — exactly the collision the namespace is for,
 * manufactured. A namespace is one segment: no colon, no blank.
 */
export function namespacedId(localId: string, namespace: string = ID_NAMESPACE): string {
  const trimmed = localId.trim();
  if (!trimmed) {
    throw new DocumentStoreError('A document needs a local id to be namespaced.');
  }
  const project = assertNamespace(namespace);
  // Idempotent: re-namespacing an id must not produce `notes:notes:…`, which would be a
  // second identity for the same document and would replicate as one. And a local id carrying a
  // colon of its own is refused rather than doubly namespaced or, worse, mistaken for one already
  // namespaced (`docs/zeta:notes/hello` in project `zeta` collided with `docs/notes/hello`).
  if (trimmed.startsWith(`${project}:`)) return trimmed;
  if (trimmed.includes(':')) {
    throw new DocumentStoreError(`A local id carries no colon; received ${JSON.stringify(localId)} for namespace ${JSON.stringify(project)}.`);
  }
  return `${project}:${trimmed}`;
}

/** The pattern every namespace meets — one segment, no whitespace, no colon — and `assertDocumentIsWellFormed` checks ids against. */
export const NAMESPACE_PATTERN = /^[^\s:]+$/;

/**
 * The one rule for a namespace, applied where an id is built and where a marker's project name
 * is about to become one: a single segment, no whitespace, no colon. `namespacedId` and the
 * well-formedness check used to disagree on whitespace, so a project named `My Docs` built ids
 * the store then refused as "not namespaced".
 */
export function assertNamespace(namespace: string): string {
  const project = namespace.trim();
  if (!NAMESPACE_PATTERN.test(project)) {
    throw new DocumentStoreError(
      `A namespace is one segment with no whitespace and no colon; received ${JSON.stringify(namespace)}. ` +
        "Name the project in the marker's project.json accordingly.",
    );
  }
  return project;
}

/**
 * 🔴 **Lower-cased and trimmed, key and value both.**
 *
 * A store that keeps ADR status capitalised — `Accepted` — and indexes it case-sensitively makes
 * capitalised values unqueryable, so the filter returns **nothing at all** rather than erroring. A search that silently returns zero rows is indistinguishable from a corpus with no
 * matches.
 *
 * FTS5's `unicode61` tokenizer folds case, so the text path here would not reproduce that. This is
 * normalised anyway because `doc-facet` is also read by **exact TypeQLite match**, and that path is
 * case-sensitive. The presentation form belongs to whoever renders it.
 */
export function normaliseFacet(facet: DocumentFacet): DocumentFacet {
  const name = facet.name.trim().toLowerCase();
  const value = facet.value.trim().toLowerCase();
  if (!name) {
    throw new DocumentStoreError('A facet needs a name.');
  }
  if (name.includes(':')) {
    throw new DocumentStoreError(
      `Facet name "${facet.name}" contains ':', which separates name from value in storage.`,
    );
  }
  return { name, value };
}

export function normaliseTag(tag: string): string {
  const normalised = tag.trim().toLowerCase();
  if (!normalised) {
    throw new DocumentStoreError('A tag cannot be blank.');
  }
  return normalised;
}

/** `name:value`, the single string a `doc-facet` attribute holds. */
export function facetToAttribute(facet: DocumentFacet): string {
  const { name, value } = normaliseFacet(facet);
  return `${name}:${value}`;
}

export function facetFromAttribute(attribute: string): DocumentFacet {
  const separator = attribute.indexOf(':');
  if (separator < 0) {
    throw new DocumentStoreError(
      `Stored facet "${attribute}" has no ':' separating name from value.`,
    );
  }
  return {
    name: attribute.slice(0, separator),
    value: attribute.slice(separator + 1),
  };
}

/** Every kind the store admits — for a caller that must sweep the store one kind at a time. */
export const DOCUMENT_KINDS: readonly DocumentKind[] = [
  'adr',
  'standard',
  'feature',
  'checklist',
  'summary',
  'initiative',
  'content',
  'vision',
  'review',
  'memory',
  'note',
];

export function assertDocumentIsWellFormed(document: StoredDocument): void {
  // 🔴 A revision is calculated by the store from the content (ADR-016 D12), never supplied. A caller
  // that supplies one could make two different contents share a revision, or the same content two,
  // and replication compares revisions. Refused by name rather than ignored: an ignored field is a
  // caller believing it took effect.
  if ('revision' in (document as object)) {
    throw new DocumentStoreError(
      `Document "${document.documentId}" carries a revision. A revision is calculated by the store ` +
        'from the content and cannot be supplied; remove `revision` from the input.',
      'revision-supplied',
      REFUSED,
    );
  }
  if (!document.documentId.trim()) {
    throw new DocumentStoreError(
      'A document needs a document-id — it is the key replication agrees on.',
    );
  }
  // Namespaced means `<one segment>:<local id>` — any project's, not a constant.
  if (!/^[^\s:]+:[^\s].*/.test(document.documentId)) {
    throw new DocumentStoreError(
      `Document id "${document.documentId}" is not namespaced. Build it with namespacedId().`,
    );
  }
  if (!document.title.trim()) {
    throw new DocumentStoreError(`Document "${document.documentId}" needs a title.`);
  }
  if (!document.path.trim()) {
    throw new DocumentStoreError(
      `Document "${document.documentId}" needs a path — path is data, not provenance.`,
    );
  }
  if (!DOCUMENT_KINDS.includes(document.kind)) {
    throw new DocumentStoreError(
      `Document "${document.documentId}" has kind "${document.kind}", which is not one of: ${DOCUMENT_KINDS.join(', ')}.`,
    );
  }
  // 🔴 An empty body is allowed and an absent one is not. A document with nothing in it is a real
  // state — a placeholder file exists in this corpus — but `undefined` reaching a TypeQLite insert
  // writes the string "undefined", which is the ADR-015 D13 defect in slow motion.
  if (typeof document.body !== 'string') {
    throw new DocumentStoreError(
      `Document "${document.documentId}" has no body. An empty string is valid; absent is not.`,
    );
  }
}

/** Normalises facets and tags together, so a caller cannot normalise one and forget the other. */
export function normalised(document: StoredDocument): StoredDocument {
  return {
    ...document,
    facets: document.facets.map(normaliseFacet),
    tags: document.tags.map(normaliseTag),
  };
}

/** Published when a document is added, carrying what the engine reported while writing it. */
export class DocumentAddedEvent {
  public constructor(
    public readonly documentId: string,
    public readonly kind: DocumentKind,
    public readonly diagnostics: readonly ExecutionDiagnostic[],
  ) {}
}
