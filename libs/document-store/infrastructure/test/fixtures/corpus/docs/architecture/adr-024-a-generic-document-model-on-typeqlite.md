# ADR-024: A Generic Document Model on TypeQLite

- **Status:** Accepted — **2026-09-01, by the founder**
- **Date:** 2026-09-01
- **Decision owners:** LeanAgileOS maintainers
- **Extends:** [ADR-018](adr-018-typeql-engine-as-a-port.md) and
  [ADR-020](adr-020-typeqlite-change-log-and-sync-as-a-port.md) — the engine and its change log are
  unchanged; this decides what a `document` is on top of them
- **Feature:** [DocumentStore](../planning/document-store/document-store.feature.md), **F2** of the
  [DataStore Product initiative](../planning/datastore-product/datastore-product.initiative.md)

> 🔴 **Prior-art search could not run.** `search-docs` cannot see this repository's documents —
> `docs-store` globs `docs/architecture/**/adr-*.md` against `singularity`'s workspace root, and the
> string `lean-agile-os` appears nowhere in it. ADR-017, 018, 020, 021, 022 and 023 were each
> written without it; this is the seventh.
>
> **Disk substitute run** over `docs/architecture/*.md` for *document*, *search*, *corpus* and
> *index*. Hits: ADR-018 (the engine as a port), ADR-020 (the change log and FTS5), ADR-005 (AI chat
> grounding, which retrieves manuscript content and is the nearest thing to a prior consumer). All
> three are cited below.
>
> 🔴 **This ADR is the last one that should have to say this.** [F4 ADR
> Pipeline](../planning/adr-pipeline/adr-pipeline.feature.md) closes the gap, and it is downstream
> of the decision recorded here.

---

## Context

`document-store` is F2 of the DataStore Product initiative: a generic document context on TypeQLite,
whose first consumer is this repository's own documentation. **Generic is the constraint that makes
it hard**, because the first consumer is homogeneous enough to mislead.

A [corpus survey](../planning/document-store/phases/00-scope-and-adr/corpus-survey.md) was run over
all **225** documents before any model was drawn. It found:

- **Four kinds carry structured fields; three disagree about the syntax.** ADRs use a `-` bullet
  list; standards use a `·`-joined `>` blockquote; `VISION.md` puts `**Status:**` mid-paragraph.
- 🔴 **158 of 225 documents carry no structured fields at all.** Phase checklists and summaries
  alone are **122** of them, and they are identified by their *path*, not their contents.
- Variance exists **within** a kind: ADRs since 023 carry `Extends:`/`Implements:` lines ADR-001 has
  not, and ADR-017 D9 and ADR-018 D10 are amended and retired **in place** under a struck heading
  with the original text preserved.

The obvious model — `status`, `date`, `deciders` as attributes — fits the 26 ADRs and leaves 158
documents with empty columns and a `status` filter that silently excludes almost the whole corpus.
That failure would not surface in F2. It would surface in **F4**, three features downstream, which
is exactly the risk the feature document names.

## Decision

**1. A document is five required attributes and nothing else.** `doc-id` (`@key`), `doc-title`,
`doc-kind`, `doc-path`, `doc-body`. One entity type for every kind of document.

**2. All other metadata is a facet or a tag**, both repeated attributes: `doc-facet` holding
`name:value`, and `doc-tag` holding a bare token. A document has the metadata it has; absence is
absence rather than null.

**3. 🔴 `doc-path` is data, not provenance.** The dominant document in this corpus has no metadata
and a strong path convention — `<feature>/phases/<NN>-<slug>/checklist.md` carries more reliable
structure than anything inside the file.

**4. 🔴 Facets are normalised — lower-cased and trimmed, key and value — at ingest.**
`singularity`'s `docs-store` stores ADR status as `Accepted`, and its Nouveau index makes capitalised
values unqueryable: the filter returns **nothing at all** rather than erroring. FTS5's `unicode61`
tokenizer folds case, so the text path here would not reproduce it — but `doc-facet` is also read by
**exact TypeQL match**, and that path is case-sensitive. Presentation belongs to the renderer.

**5. Ids are namespaced: `lean-agile-os:<local-id>`.** `singularity`'s ids are `adr-<NNN>-<slug>`
with no repository prefix, so its ADR-020 and this repository's ADR-020 collide by number.
Federating the two corpora is out of scope and may never happen; an id scheme that **forecloses** it
would be a decision made by accident. Below the namespace, the local id is the repository-relative
path minus `docs/` and `.md`, except ADRs, which keep `adr-<NNN>-<slug>` because that is how every
cross-reference in the corpus already names them.

**6. 🔴 No relations.** The model is one entity with repeated attributes. **A TypeQL relation with no
`@key` falls back to a rowid identity and cannot replicate** — all four relations in the skills
schema are affected by this. A facet has no natural key; `(document, name, value)` would have to be
synthesised into a string to key on, at which point it is an attribute in a relation's costume.

**7. Search is layered, not reimplemented.** `FullTextIndex` is already wired into `ChangeLog` and
updated **inside projection** (ADR-020), so indexing is a property of writing rather than a second
step that can lag. The store owns the document; the index owns retrieval.

**8. 🔴 The index's columns constrain the attribute names.** `FullTextIndex` builds its `tags`
column from attributes matching `/(^|-)tags?$/` and `status` from an attribute named exactly
`status`. `doc-tag` matches, and is indexed as a tag for free. **`doc-facet` does not**, and is
searched by exact TypeQL match rather than by pretending FTS5 can answer it.

**9. The context never learns what an ADR is.** No `status` attribute, no `supersedes` edge. Reading
a bullet list, a `·`-joined blockquote or a mid-paragraph bold run and producing facets is
**extraction**, and it belongs to F4 in `mvp`. The store cannot distinguish `status:accepted` from
`flavour:vanilla`, and that is the property being protected.

**10. No CouchDB, no Nouveau, no Docker** is introduced by this decision or anything implementing
it. TypeQLite Sync shipped all three things `docs-store` keeps CouchDB for — durable storage with
revisions, replication, and FTS5 search measured differentially against Nouveau over ~2,880 real
documents. Keeping the Docker-removal endgame reachable is the reason to build on TypeQLite at all.

## Consequences

### Positive

- **The model is decided against 225 documents rather than 26.** The kind that dominates the corpus
  — a checklist with no metadata — is a first-class citizen rather than a degenerate case.
- **Extraction can change without a migration.** Facets are data; a better ADR extractor in F4
  re-ingests and produces different facets against an unchanged schema.
- **It replicates.** No keyless relation, so nothing in the model has a rowid identity.
- **Federation stays possible** without being paid for now.

### Negative / Constraints

- 🔴 **`name:value` in one string is stringly-typed.** There is no facet type system and no
  validation that `date:2026-08-31` parses. The store cannot help a caller that writes
  `stat:acepted`, and F4 owns whatever schema-of-facets ever exists.
- **Exact-cardinality questions about tags cannot be asked** — FTS5's `tags` is a single column
  holding several values, where Nouveau indexes `tag` as genuinely multi-valued. Carried forward
  from ADR-020 rather than rediscovered.
- **Lucene's fuzzy (`~`), boost (`^`) and range syntax have no equivalent.** A query using them is a
  caller error, not an empty result.
- **Two query paths.** Full text goes through FTS5 and facets through TypeQL, so a caller wanting
  both is issuing two questions. Unifying them would mean the store reimplementing an index.

### What was rejected

- **`status` / `date` / `deciders` as attributes.** Fits 26 documents, fails 158. This is the
  decision the whole ADR exists to make.
- **A `documentation-store` context.** Rejected 2026-09-01: it sits one letter from `document-store`
  while meaning something else, and splits a generic capability to serve one consumer. *"This
  project's documentation"* is named at the `mvp` level instead.
- **A `document-facet` relation.** Cannot replicate without a `@key` it does not naturally have.
- **Taking `singularity`'s extractors as a dependency.** They are prior art to read; that repository
  is maintenance-only and its store serves its own corpus.

## References

- [ADR-018 — The TypeQL engine is a port](adr-018-typeql-engine-as-a-port.md)
- [ADR-020 — A change log belongs to the engine, and sync is a port](adr-020-typeqlite-change-log-and-sync-as-a-port.md)
- [ADR-005 — Platform AI Chat scope and boundaries](adr-005-platform-ai-chat-scope-and-boundaries.md)
- [Corpus survey](../planning/document-store/phases/00-scope-and-adr/corpus-survey.md) ·
  [Document model](../planning/document-store/phases/00-scope-and-adr/document-model.md)
