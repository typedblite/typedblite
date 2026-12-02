# Phase 01 — The context: `add`, `get`, and TypeQLite persistence — Summary

> Branch: `phase/document-store/01-context`, cut from `feat/document-store` 2026-09-01 and closed
> the same day.
> Feature: [DocumentStore](../../document-store.feature.md) — **F2** of the
> [DataStore Product initiative](../../../datastore-product/datastore-product.initiative.md).
> [Checklist](checklist.md).

## Goal

The `document-store` bounded context, on the model
[ADR-024](../../../../architecture/adr-024-a-generic-document-model-on-typeqlite.md) fixed.

## Scope

Three new packages — `libs/platform/document-store/{domain,application,infrastructure}` — plus
`tsconfig.base.json` path entries. Search is Phase 02 and is not begun here.

## What was actually built

### The domain

`StoredDocument` — five required attributes plus repeated facets and tags.

🔴 **Named `StoredDocument`, not `Document`.** `dom` is in `tsconfig.base.json`'s `lib`, so a domain
type called `Document` shadows the global one, and an un-imported `Document` in a spec resolves
**silently** to the DOM type rather than failing to compile. A name collision that type-checks is
worse than one that does not.

Normalisation lives in the domain and is applied on the way in: `normaliseFacet` lower-cases and
trims name and value, `namespacedId` is **idempotent** — re-namespacing must not produce
`lean-agile-os:lean-agile-os:…`, which would be a second identity for one document and would
replicate as one.

`assertDocumentIsWellFormed` draws one line worth naming: **an empty body is valid and an absent one
is not.** A placeholder file is a real state; `undefined` reaching a TypeQL insert writes the string
`"undefined"`, which is ADR-015 D13 in slow motion and unrecoverable once stored.

### The schema

`document-store.schema.typeql` — one entity, seven attributes, **no relations** (ADR-024 D6), with
the reason in the file rather than only in the ADR. `doc-id @key`, and the comment carries forward
`graph-store`'s hard-won warning that `@key` is unique per **attribute type** across every entity
owning it, so a key attribute can never double as an ordinary reference.

### The infrastructure

`TypeQliteDocumentRepository` and `openDocumentStore`, applying the schema so no caller can forget
the `define`.

🔴 **`get` issues three queries, and that is forced by the model rather than chosen.** Facets and
tags are *repeated* attributes, so a single match asking `has doc-facet $f` returns one row per
facet — and **zero rows for a document that has none**. Folding them into the base match would make
every facet-less document read back as **absent**: 158 of the 225 documents in this corpus, the
normal case, silently reported as missing. There is a test named for exactly that.

### The application

Two messages, two handlers, `DocumentStoreApplicationModule.withRepository(provider)` — the fourth
context to need that shape, because Nest resolves a provider in its **declaring** module's scope.
`AddDocumentHandler` takes `EventBus` by **explicit token**, since `tsx`/esbuild emits no decorator
metadata and `graph-store` lost 90 seconds to a timeout learning it.

## 🔴 Proven against real files

The Definition of Done as two tests, both reading from `docs/` rather than from fixtures:

| Test | Reads | Asserts |
| ---- | ----- | ------- |
| An ADR round-trips with its facets | `adr-024-…md` — 6 KB of real Markdown | Title, path, **body byte-for-byte**, three facets, `Proposed` stored and `proposed` returned |
| A phase checklist round-trips | this phase's own `checklist.md` | **Zero facets, zero tags**, and *not* absent |

Plus: a facet-less document is not reported absent, a body of quotes, backslashes, `$`, braces and a
fenced TypeQL block survives intact, a duplicate `doc-id` is rejected because `@key` is a real
constraint, and an un-namespaced id is refused.

**A store proven on hand-written samples is proven against the author's idea of a document.**
`singularity`'s store had four under-extraction regressions and its first real use of the read path
found it 175 documents short.

## Exit evidence

| Gate | Result |
| ---- | ------ |
| `document-store-domain` | ✅ 15 tests |
| `document-store-application` | ✅ 3 tests, including no-undefined-dependency |
| `document-store-infrastructure` | ✅ 7 tests, against real files, in 0.44s |
| Lint, test, build | ✅ **41 projects** — three new — exit code read directly, cold cache **0/122 hits** |

## One thing the scaffold cost

🔴 **A copied package skeleton silently omits `.swcrc`**, because it is a dotfile and a `for f in …`
loop over named files does not see it. The failure is `ENOENT: … /.swcrc` at **build** time, not at
test time, so it surfaces only when something downstream depends on the package. Worth knowing for
F3, which adds another package.

## Handoff

**Phase 02 — search.** It gets the pieces it needs already in place:

1. 🔴 **`doc-tag` is named to match `FullTextIndex`'s `/(^|-)tags?$/`**, so tag indexing comes free.
   Renaming it later is a re-index, not a rename.
2. `openDocumentStore` accepts an `engine`, which is how a caller reaches the `ChangeLog` — and the
   full-text index lives on it, updated **inside projection**, so the index cannot lag the store.
3. **Facets are searched by exact TypeQL match, not FTS5** (ADR-024 D8). Full text, facets and tags
   must be asserted **separately**, because they fail differently.

**Phase 03** builds the tool surface in F1's shape — aggregate-first naming, the descriptor
`validate` hook, and a coverage **plus** dispatch test.
