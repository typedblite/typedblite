# Phase 02 — Search: FTS5 full text, facets and tags — Checklist

> Branch: `phase/document-store/02-search`, cut from `feat/document-store` 2026-09-01.
> Feature: [DocumentStore](../../document-store.feature.md) — **F2** of the
> [DataStore Product initiative](../../../datastore-product/datastore-product.initiative.md).
> Exit gate per the [Multi-Phase Lifecycle Standard](../../../../standards/governance/multi-phase-lifecycle-standard.md).

## Goal

Search worth the name: **full text, facets and tags**. A store that only does `LIKE` would not
replace what this is meant to replace.

🔴 **Split from Phase 01 on purpose.** Search is where a document store is actually judged, and
folding it in invites the feature being declared done when `get` works.

## The two query paths, and why there are two

Per [ADR-024](../../../../architecture/adr-024-a-generic-document-model-on-typeqlite.md) D7/D8:

| Question | Path |
| -------- | ---- |
| Free text | FTS5 `text:` |
| Tags | FTS5 `tags:` — `doc-tag` matches `FullTextIndex`'s `/(^|-)tags?$/` |
| Facets | **Exact TypeQL match** — `doc-facet` does *not* match that pattern |
| Kind | TypeQL, or FTS5's `doctype` column |

- [x] The port grows a `search` method; the criteria type carries text, kind, tags and facets.
- [x] 🔴 **A caller reaches full text through the engine, not the database.** `FullTextIndex` lives
      on `ChangeLog`, which lives on `SqliteEngine` — so the repository must be given the engine.
      Making it optional would reproduce the silent-default failure F1 Phase 02 removed.
- [x] 🔴 Map a `SearchHit`'s `entityId` back to a `documentId`. Identity is `<type>/<key value>`
      (`canonical.ts`), so an FTS hit is `document/lean-agile-os:…` — asserted, not assumed.

## 🔴 Asserted separately, because they fail differently

- [x] Full text finds a document by a word in its **body**, not only its title.
- [x] Tag search finds a document by tag and **excludes** one without it.
- [x] Facet search finds a document by `name:value` and **excludes** a document with the same facet
      *name* and a different value — the assertion that catches a substring match pretending to be
      an exact one.
- [x] Kind filtering narrows a result set that full text alone would over-return.
- [x] Combining text **and** a facet returns their intersection, and a test proves the intersection
      is smaller than either side.
- [x] 🔴 A facet filter whose value was stored capitalised still matches. `docs-store`'s status
      filter returns **nothing at all** rather than erroring, which is indistinguishable from a
      corpus with no matches.
- [x] Zero results is an empty array, never an error, and never `undefined`.

## Proven on real files

- [x] Ingest a **real, mixed** slice of this repository — ADRs, a checklist, a summary, a standard —
      and search it. Not fixtures.
- [x] 🔴 **A named document that must be findable**, by a word that is not in its title. A count is
      not evidence; `singularity`'s store had four under-extraction regressions and its first real
      use found it 175 documents short.
- [x] The limit is honoured, and the default is documented.

## Known limits — recorded, not discovered later

- [x] The FTS5 `tags` column is **one string holding several values**, so exact-cardinality
      questions cannot be asked. Already Deferred; confirm the behaviour rather than assume it.
- [x] Lucene's fuzzy (`~`), boost (`^`) and range syntax have no equivalent. Establish what a query
      using them actually does here, and record it.

## Housekeeping

- [x] Register row updated to this phase.
- [x] `nx run-many -t lint test build` green on a **cold cache** (`npx nx reset` first), redirected
      to a file with `$?` read directly.
- [x] Anything deferred is in the feature doc's **Deferred** section.
- [x] `summary.md` written.
- [x] Feature doc's phase table updated: row 02 `Complete`, linked to `summary.md`.
- [ ] Branch merged into `feat/document-store` and deleted (ADR-008).

## Out of scope for this phase

- **Recall as a judgement.** 🔴 *"Finding a decision whose title you would not have guessed"* belongs
  to [F4](../../../adr-pipeline/adr-pipeline.feature.md), which has the corpus ingested and a
  consumer to ask. What this phase proves is narrower and mechanical.
- **The tool surface and runtime module** — Phase 03.
- **Extraction.** The context still must not learn what an ADR is (ADR-024 D9).
- **CouchDB, Nouveau, Docker.**
