---
kind: summary
status: in-progress
feature: doc-ingest
phase: 02-ingest
---

# Phase 02 — The ingest, documents only: Summary

**Status:** in progress, written as the phase is built · **Branch:** `phase/doc-ingest/02-ingest` ·
**Checklist:** [checklist.md](checklist.md)

This summary is completed at the phase's close. Until then it holds the decisions the phase takes, written when each is taken
(the checklist's process item), so none is reconstructed from a diff.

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
