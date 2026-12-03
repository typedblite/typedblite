---
kind: summary
status: complete
feature: doc-ingest
phase: 01-extraction
---

# Phase 01 — Extraction: Summary

**Closed:** 2026-12-02 (build and local gate; CI and the merge are still to do, see below) ·
**Branch:** `phase/doc-ingest/01-extraction`, into `feat/doc-ingest` · **Checklist:** [checklist.md](checklist.md)

## Goal

A new library, `libs/doc-ingest/domain`, that turns a file's path and text into a document, its facets, its references and its
links with **no I/O, no framework and no store**, and a sweep over this repository's `docs/` that fails by name.

## What was built

`@typedblite/doc-ingest-domain`, the 15th published package, depending only on `@typedblite/document-store-domain`.

- **The library:** front-matter splitting (BOM, CRLF, unclosed block), the YAML subset, the header-block fallback, title, kind,
  id and path, facets, the closed list of thirteen reference keys, reference resolution, link extraction and link resolution,
  and `extractDocument` / `resolveEdges` over them. 177 specs.
- **The architecture is enforced, not described:** `purity.spec.ts` allow-lists imports (only relative, or the document store),
  forbids `@nestjs/*` in any dependency field, and `tsconfig.src.json` has `"types": []` so a Node global fails the build.
- **Two sweeps:** a frozen fixture corpus of 21 documents with exact counts, and a live sweep over `docs/` that asserts
  invariants and no counts.
- **24 documents under `docs/` gained front matter** (at the maintainer's request, mid-phase): the five early ADRs, the three
  memories, the guides, development pages, READMEs and the launch plan. The two `.tql.md` notebooks were left alone.

## Decisions taken

Each is inside ADR-016's bounds.

- **An empty scalar gives no facet.** `key:` with nothing after it and no list under it, an empty list, and an empty item
  (`''`) each give no facet and no problem. A facet with an empty value would be searchable and meaningless.
- **Every key becomes facets, `title` and `kind` included.** ADR-016 D4 says a key becomes a facet, and names no exception.
  The document's own fields are read from those keys, but a search by facet finds them too. The same name and value twice
  give one facet.
- **Text is normalised before anything reads it:** a leading BOM is dropped and CRLF or a lone CR becomes LF, and the body
  stored is that normalised text, so one file is one revision on every platform.
- **A file with a malformed front-matter block has no facets from it and one problem**, but is still extracted: its body, its
  title and its links stand. Only the first malformation in a block is reported.
- **The header-block fallback is general, not limited to known labels.** Every `- **Label:** value` under the H1 is an entry
  (label lower-cased, spaces as hyphens, the value text as written). Interpreting a value (a status qualifier, a link list) is
  deferred.
- **A document must open with its H1 for the header fallback to apply**, and a file with no H1 first has no header block.
- **A duplicate key is a named problem, not last-wins.** Two `status:` lines in one block make the block malformed (the second
  line is named, keys compared ignoring case), so the author is told rather than one value silently winning.
- **A comma inside a quoted item is supported.** `["one, two", five]` is two items; an unquoted item still ends at its comma.
- **The reference-style link (`[text][ref]` with a `[ref]: target.md` definition) is Deferred.** No document in this
  repository's `docs/` writes one as a link to a Markdown file, and a wrong guess here would draw edges nobody wrote. It
  goes under the feature document's Deferred list at the exit gate, with the trigger: a corpus that uses them.
- **The shape of the output.** `extractDocument({ path, markdown, namespace? })` returns
  `{ document, source, references, links, problems }`: `document` is a `StoredDocument` ready for `document.add` (tags empty),
  `source` says where the metadata came from (`front-matter`, `header-block` or `none`), `references` are `{ key, token, line }`
  and `links` are `{ target, text, line }`, both **as written and unresolved**. Resolving is a second pure step,
  `resolveEdges(extraction, known)`, which takes the set of known documents and returns `{ edges, problems }`, an edge being
  `{ id, from, to, label }` with the ADR's id `<from>|<label>|<to>` and the label the reference key or `links-to`. The same
  relation twice is one edge. A **problem** is `{ type, file, line?, detail }`, where `type` is one of
  `malformed-front-matter`, `unknown-kind`, `invalid-facet-name`, `unresolved-reference`, `ambiguous-reference` and
  `unresolved-link`. Nothing is thrown for a file's contents; only an empty path, a bad namespace or a colon in the path throws.
- **Only front matter's values are references.** A header block's `Extends:` is prose with links and qualifiers in it, so it
  gives facets but no reference edges. The links in its body are still links.

## Exit evidence

- **Clean-tree `npm run gate`: green**, 14 of 14 steps, on Node 24.19.0 / Linux, after it deleted every `out/` and
  `*.tsbuildinfo` (build, typecheck, API, tests with the coverage floor on `CI=true`, WASM, browser, playground, sync demo,
  website, VS Code e2e, clean-room install, five-minute tour).
- **Library coverage:** 98.0% statements, 94.7% branches, 100% functions, 99.6% lines, against an 80% floor, with no file
  excluded beyond the shared config.
- **Conformance unchanged at 1742 of 1756:** `baseline.json` sums to 1742, the report card in the gate passed, and nothing
  under `libs/conformance`, `libs/runtime` or `libs/language` differs from `main`.
- **`check-packages` passes:** 23 files, 18.0 kB; the fixtures under `test/` are not packed.
- **Every "checked to fail" item was mutation-checked**, the planted change named in its checklist line, then restored.

## What was measured

The live sweep over this repository's `docs/` at the close: **124 documents, 444 resolved edges**, no malformed front matter, no
unknown kind, every status in the sweep's vocabulary, and **54 resolution problems**: 49 `unresolved-link` and 5
`unresolved-reference`. The links are to Markdown files that are not under `docs/` (`../apps/cli/README.md`,
`../CONFORMANCE.md`), which a corpus of `docs/` cannot resolve. The five references are values such as the lifecycle
standard's `applies-to: any effort spanning more than one session`, which is prose under a reference key.

## What differed from the plan

- **`out/` and the `tsbuildinfo` were committed by mistake** in the first library commit, because the library had no
  `.gitignore`. Fixed in `40ff0a3` (the sibling's `.gitignore`, and the files untracked); the history keeps the mistake.
- **`amended-by` is not in the closed list of reference keys.** ADR-001 now says `amended-by: [adr-002]`, which is a facet and
  draws no edge, while ADR-002's `amends: [adr-001]` draws the edge. ADR-016 D7 names the thirteen; adding a fourteenth is an
  edit to ADR-016 and the list, not something this phase does quietly.
- Not every checklist item is done: **CI dispatched on the phase branch** and **merged into `feat/doc-ingest`** are open,
  because nothing has been pushed (PR #171 stays open until the maintainer says).

## For Phase 02

- **Build `known` from the store as well as the run** (ADR-016 D7): `resolveEdges` takes any `{ documentId, path }[]`.
- **Decide how the report treats a link to a file outside the corpus.** 49 of the 54 problems are links to real files that are
  simply not under `docs/`. They are reported as `unresolved-link` today, the same as a deleted target. Phase 02 should either
  separate "outside the corpus" from "no such file" or accept the noise; the ingest has no way to tell them apart without
  reading the file system, which the library never does.
- **The five prose `applies-to` values** will appear as unresolved references. Either the standard's front matter changes or
  `applies-to` is read differently; that is a documents decision, not an extraction one.
- **Decision still open from Phase 00:** `document.update` as one transaction and the document schema taking `doc-revision` on
  an existing store are Phase 02's to prove. The library hands over `document.body` as normalised text, which is what the
  revision will be computed from.
- Deferred, recorded in the feature document: the reference-style link, and interpreting a header block's values.
