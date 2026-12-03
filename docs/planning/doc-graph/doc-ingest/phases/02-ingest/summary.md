---
kind: summary
status: complete
feature: doc-ingest
phase: 02-ingest
---

# Phase 02 — The ingest, documents only: Summary

**Closed:** 2026-12-03 (build, local gate and CI; the merge into `feat/doc-ingest` follows) ·
**Branch:** `phase/doc-ingest/02-ingest`, PR #175 · **Checklist:** [checklist.md](checklist.md)

## Goal

`documentation.ingest` over documents only: a path to a file or a folder is read, each Markdown file becomes a stored document with
a revision, a re-run changes nothing that did not change, and a folder run retires what is gone. No graph yet.

## Scope

In: the revision in the document store (`doc-revision`, `RevisedDocument`), `document.update` and `document.list`, two new
libraries (`doc-ingest-application`, `doc-ingest-infrastructure`), the corpus reader, the `documentation.ingest` command on all
five `data-store` transports, an acceptance feature for every new command and query, and the end-to-end and kill tests.
Out: nodes and edges (Phase 03), the extension (Phase 04), packaging and release (Phase 05).

## What was built

- **Document store:** an optional `doc-revision` attribute (calculated by the store from the content with `computeRevision`, refused
  by name if a caller supplies one), `document.update` (delete plus insert in one transaction, identical content not written) and
  `document.list` (id order, `limit`, `offset`, `kind`, `path-prefix`).
- **`@typedblite/doc-ingest-application`:** `IngestDocumentationCommand`, its handler, the `CorpusReader` port (owned here), the
  `IngestReport`, and the `documentation.ingest` descriptor. Layering is enforced by `architecture.spec.ts`.
- **`@typedblite/doc-ingest-infrastructure`:** `FileSystemCorpusReader`, the only file-system code, which never writes and never
  follows a symbolic link, and `DocIngestRuntimeModule.forProject`.
- **`data-store`:** 14 operations on CLI, REPL, sidecar, HTTP and MCP; `documentation.ingest` and `document.update` are in the MCP
  write tier, `document.list` in the read tier. The project name comes from the marker.
- **Proof:** an end-to-end test, a kill test (SIGKILL mid-update leaves the old content; a naive update loses the document, so the
  test is checked to fail), and 15 Cucumber scenarios for the ingest plus update and list features.

## Exit evidence

- **Clean-tree `npm run gate`: green**, 14 of 14 steps, after deleting every `out/` and `*.tsbuildinfo`. It ran before the final
  commit, a test-only change that makes two data-store tests tolerate Node 22's output and a slower machine.
- **CI dispatched on the phase branch** (run 47065296700): every job succeeded, Node 22, 22.16 and the Windows legs included; the
  PR title check passed.
- **Coverage, against the 80% floor, lines / functions:** doc-ingest-domain 99.6 / 100, doc-ingest-application 95.7 / 97.1,
  doc-ingest-infrastructure 94.9 / 87.5, document-store-domain 92.4 / 89.5, document-store-application 89.8 / 86.7,
  document-store-infrastructure 96.5 / 96.9, data-store 91.0 / 94.9. `vitest.shared.ts` is unchanged: no exclusion beyond `index.ts`,
  specs, tests, contracts and `.d.ts`.
- **Conformance unchanged at 1742 of 1756:** `baseline.json` sums to 1742, the conformance test target passes, and nothing under
  `libs/conformance`, `libs/runtime`, `libs/language`, `libs/session` or `libs/node-host` differs from `feat/doc-ingest`.
- **Acceptance guard:** 15 commands and queries covered, 63 scenarios.
- **Every "checked to fail" item was mutation-checked**, the planted change named in its checklist line, then restored.

## Measurements

Both were handed over from Phase 00 as *not measured*. Each is a script in [measurements/](measurements/), run on a scratch store in
the OS temp directory against the built libraries (`npm run build` first), and each exits 0 and changes nothing else.

**1. A document update is one transaction** ([update-transaction.mjs](measurements/update-transaction.mjs)). The write
`document.update` will make is delete the document's row and insert it again, inside one `TypeDBLiteDatabase.transaction`.

| Case | Documents stored | Title | Facets |
| ---- | ---------------- | ----- | ------ |
| An error thrown before the commit | 1 | `Old` | `status:draft` |
| A commit | 1 | `New` | `owner:two`, `status:accepted` |
| **Process killed (SIGKILL) between the delete and the insert, in a transaction** | **1** | **`Old`** | `status:draft` |
| *Control:* the same kill with **no** transaction | **0** | none | none |

So an interrupted update leaves the document at its **old** content, never missing and never half written, and the same two
statements without a transaction lose the document on a kill. The control is the shape of the kill test's "checked to fail".
Not measured: TypeQLite's `update` clause replacing an existing `doc-revision` value; `document.update` will delete and insert, so it
does not need it.

**2. The document schema takes `doc-revision` on an existing store** ([revision-schema.mjs](measurements/revision-schema.mjs)).
Three documents written under the current schema, then the store reopened under the schema with `attribute doc-revision` and
`owns doc-revision` added:

| Question | Answer |
| -------- | ------ |
| Does it open? | Yes |
| Are the old rows kept? | All three documents, and all three facets |
| Are the old documents read as having a revision? | **No**, none of them has one |
| Does a revision write work on an old document and on a new one? | Yes: `update $d has doc-revision "1-aaa"` on an old one, and an insert carrying `doc-revision` on a new one |
| Does an old document without a revision stay without? | Yes, the two untouched ones |
| Does full-text search still find the old and the new? | Yes, all four |

So the schema applies on open with no separate migration, as the graph schema's equivalent does, and an old document is read as
having no revision until its content next changes (ADR-016 D12, *Old stores*).

## Decisions taken

Each is inside ADR-016's bounds.

### How `revision` appears in the types

A separate read type, `RevisedDocument extends StoredDocument { revision?: string }`, returned by `document.get`; `DocumentSearchHit`
gains an optional `revision`. `StoredDocument` stays the input type and has no such field. Because TypeScript cannot refuse an extra
property from an untyped caller (JSON over a transport), the input is **also refused at runtime, by name**: `assertDocumentIsWellFormed`
(code `revision-supplied`) and the `document.add` descriptor's `validate`. The alternative, one type with an optional field,
would have let a caller's `revision` reach the store's write path as a plain, well-typed value.

### `document.update` of an id that is not stored

Refused, with `DocumentNotFoundError` (code `document-not-found`, exit 3), and nothing is added. A caller that meant to change a
document and mistyped its id must hear it; the ingest, which knows whether it has seen an id, chooses between `add` and `update`
itself. It returns `{ changed, revision }`: the revision the document now has, and whether anything was written. Identical content
returns `changed: false` with the revision it already had, or no revision for a document stored before revisions existed.

### `document.list`'s shape

`limit` and `offset` (default limit 100, offset 0), **id order**, and the filters `kind` and `path-prefix`. The result is
`{ documents, total, limit, offset }`, with `total` the whole match. Offset, not a cursor: the corpus is a few hundred documents
and a cursor would add a token the ingest has no use for. The path prefix is what retiring a folder needs (ADR-016 D9), and it is
matched by the repository after the query returns (not measured against a TypeQLite string-prefix match, which was not tried).
A CLI flag arrives as text, so `limit` and `offset` also accept a string of digits.

### A link to a file that exists but is not in the corpus, against one that is gone

**The report does not separate them.** Both are an `unresolved-link` in `problems.links`, with the path the link names in its detail.
Measured over a copy of this repository's `docs/`: of the 51 link problems, **51 name a file that exists** (READMEs and source
files outside `docs/`) and **none names a file that is gone**. A split would today put everything on one side and nothing on the
other, and would cost a port method that only the infrastructure could answer. It is worth having when a gone link first appears:
a dangling link is a real defect and 51 benign lines bury it. **Phase 04**, which shows the report, is where that noise is felt,
so the question goes there with this number.

### The prose `applies-to` values

**The report simply shows them.** The Phase 01 count of five was wrong or has since changed: there are **two** prose values, in
`typedblite-conformance-standard.md` and `multi-phase-lifecycle-standard.md`. Each is an `unresolved-reference` that draws no edge,
and the report says so. The front matter is not changed (the sentences are the authors' meaning) and `applies-to` stays in
ADR-016's closed list of reference keys (an ADR decision this phase does not reopen). The other three of the five reference
problems are real dangling references: two `features:` values for documents not yet written and a `depends-on: data-store`.

### A symbolic link inside the corpus

**Not followed and not read, and named in the report's `excluded` with the reason `symbolic link`.** A link in the walk would
otherwise be an ingest of whatever it points at, possibly outside the project, so the reader never opens one; naming it means it
is not a silent skip. A symlink given as the path itself is refused (`path-outside-project`). Spec: the reader's
`does not follow a symbolic link met in the walk, and names it`.

### The report's shape, and nodes and edges before Phase 03

The report is flat: `scope`, `filesRead`, `added`/`updated`/`unchanged` and the same `byKind`, `retired`, `notIngested`,
`unreadable`, `excluded`, and `problems` grouped as `malformedFrontMatter`, `unknownKinds`, `invalidFacetNames`, `references` and
`links`. Phase 03 **adds** `nodes` and `edges`; adding an optional field changes no reader. **Before Phase 03 they are absent, not
zero**: a zero would claim that no edges were drawn by a run that never tried to. A spec pins the exact key list, so Phase 03 must
update it on purpose.

### A folder run retires a document added by hand

**It is retired, and the report names it** (`retired` carries the id and the path). ADR-016 D9 makes the folder the source of
truth for what is under it; the alternative, a retire list that spares documents the ingest did not create, would need the store to
remember who wrote what, which it does not. A single-file run, or a folder run elsewhere, leaves it alone. Specs in the handler
suite and two acceptance scenarios.

## What differed from the plan

- **CI failed once on Node 22 and 22.16**: the REPL prints extra text after its JSON there, and the kill test's guard was too
  tight on a slow machine. Both were test-side (`firstJsonValue`, kill points from the fastest of three clean runs); the product
  code did not change.
- **The prose `applies-to` count** from Phase 01 (five) is two, and the link problems number 51, not 49; see the decisions.
- **A non-transactional `update` first passed the kill test** because the pause was inside the transaction only; the pause now also
  sits on `execute`, and a mutation proved the test fails without the transaction.

## For Phase 03

- **The report gains `nodes` and `edges`** as new optional fields; the spec that pins the key list must be updated on purpose.
- **Edges need `known` from the store as well as the run** (ADR-016 D7): `resolveEdges` takes any `{ documentId, path }[]`, and
  `document.list` with a `path-prefix` is the way to read it.
- **The graph store has no `graph.edge.delete`, and `graph.node.delete` leaves edges behind** (Phase 00): a re-ingest that retires
  a document must decide how its edges go.
- **Link noise:** all 51 link problems name files that exist outside `docs/`; separate them from a gone target if Phase 04 finds the
  noise buries real ones.
- **The ingest writes documents one at a time**, each add or update its own write; a run killed halfway leaves a prefix ingested and the
  next run finishes it.
