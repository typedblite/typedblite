# Phase 01 — The context: `add`, `get`, and TypeQLite persistence — Checklist

> Branch: `phase/document-store/01-context`, cut from `feat/document-store` 2026-09-01.
> Feature: [DocumentStore](../../document-store.feature.md) — **F2** of the
> [DataStore Product initiative](../../../datastore-product/datastore-product.initiative.md).
> Exit gate per the [Multi-Phase Lifecycle Standard](../../../../standards/governance/multi-phase-lifecycle-standard.md).

## Goal

The `document-store` bounded context — domain, application, infrastructure — storing and retrieving
a document through its own port, on the model
[ADR-024](../../../../architecture/adr-024-a-generic-document-model-on-typeqlite.md) fixed.

**Phase 00 settled the model and this phase does not re-open it.** Search is Phase 02, and it is
split out precisely so this phase cannot be declared done when `get` works.

## The packages

- [x] `libs/platform/document-store/{domain,application,infrastructure}`, mirroring `graph-store`'s
      layering and its `scope:platform` / `type:*` tags.
- [x] `tsconfig.base.json` path entries for all three.

## The domain

- [x] The aggregate is **`StoredDocument`, not `Document`.** 🔴 `dom` is in `tsconfig.base.json`'s
      `lib`, so a domain type named `Document` shadows the global one — and an un-imported
      `Document` in a spec would silently resolve to the DOM type rather than failing.
- [x] Five required attributes and nothing else required, per ADR-024 D1: `documentId`, `title`,
      `kind`, `path`, `body`.
- [x] `facets` and `tags` are collections, and **empty is valid** — the shape 158 of 225 documents
      take.
- [x] 🔴 Facet normalisation lives here and is applied on the way in — lower-cased and trimmed, key
      and value both (ADR-024 D4). `docs-store`'s capitalised status values are unqueryable through
      Nouveau and return **nothing** rather than erroring.
- [x] `namespacedId` builds `lean-agile-os:<local-id>` (ADR-024 D5), and refuses a local id that
      already carries a namespace rather than double-prefixing it.
- [x] `DocumentRepository` — the port. Nothing in this layer knows about SQLite or TypeQL.

## The schema

- [x] `document-store.schema.typeql`, **no relations** (ADR-024 D6).
- [x] `doc-id @key`. 🔴 `@key` compiles to a unique index per **attribute type**, across every
      entity owning it — so a key attribute may not be reused as an ordinary reference elsewhere,
      the trap `graph-store`'s schema documents with `owning-graph-id`.
- [x] `doc-tag` is named to match `FullTextIndex`'s `/(^|-)tags?$/`, so Phase 02 gets tag indexing
      for free (ADR-024 D8). Phase 02 depends on this name; changing it later is a re-index.

## The infrastructure

- [x] `TypeQliteDocumentRepository` implementing the port, and `openDocumentStore` applying the
      schema so no caller can forget the `define`.
- [x] Every interpolation goes through `typeQlValue`, which throws on an object rather than writing
      `"[object Object]"` — the defect ADR-015 D13 names, and one a `String()` at a call site would
      quietly reintroduce.
- [x] Repeated attributes round-trip: a document with three facets and two tags comes back with
      three facets and two tags, in a stable order.

## 🔴 Proven against real files, not fixtures

- [x] `add` and `get` round-trip a **real ADR** and a **real phase checklist** read from this
      repository's `docs/`, not hand-written samples. A store proven on samples is proven against
      the author's idea of a document.
- [x] The checklist case asserts **zero facets** — the model's whole point is that the dominant
      document needs nothing the ADR has.
- [x] A body containing TypeQL-hostile characters — quotes, backslashes, `$`, braces — survives the
      round trip byte-for-byte. Every document in this corpus is Markdown full of them.

## Housekeeping

- [x] Register row updated to this phase.
- [x] `nx run-many -t lint test build` green on a **cold cache** (`npx nx reset` first). 🔴 Redirect
      to a file and read `$?` — piping into `tail` hides the "Failed tasks" block and returns
      `tail`'s exit code, which happened in F1 Phase 02.
- [x] Anything deferred is in the feature doc's **Deferred** section. Nothing new; Phase 00's three stand.
- [x] `summary.md` written.
- [x] Feature doc's phase table updated: row 01 `Complete`, linked to `summary.md`.
- [ ] Branch merged into `feat/document-store` and deleted (ADR-008).

## Out of scope for this phase

- **Search** — Phase 02. Not full text, not facet filtering, not tags.
- **The tool surface and runtime module** — Phase 03, in the shape F1 established.
- **Ingesting the corpus, and any extraction.** 🔴 The context must not learn what an ADR is
  (ADR-024 D9); extraction is F4's, in `mvp`. This phase reads real files to *prove a model*, not
  to populate a store.
- **CouchDB, Nouveau, Docker** — none may be introduced (ADR-024 D10).
