---
kind: summary
status: complete
feature: doc-ingest
phase: 00-scope-and-adr
---

# Phase 00 — Scope, accept the ADR, and re-verify what exists: Summary

**Closed:** 2026-12-02 · **Branch:** `phase/doc-ingest/00-scope-and-adr`, merged into `feat/doc-ingest` ·
**Checklist:** [checklist.md](checklist.md)

## Goal

Get ADR-016 accepted, answer the five open questions, and check the "what exists" table against `main`, so Phase 01 has
nothing to decide.

## What was built

No code, as planned.

- [ADR-016](../../../../../architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md) is
  **Accepted**: D1 to D12 as written.
- The [feature document](../../doc-ingest.feature.md) records the five answers (*Decisions taken in Phase 00*), has its
  "what exists" table re-checked, and its Phase Plan row for this phase marked complete.

## What was decided

| | |
| - | - |
| D1 | A new `doc-ingest` context in three published libraries |
| D3 | A small built-in YAML subset, no new dependency |
| D5 | Front-matter `kind` wins, the path rule is the fallback |
| D7 | An unresolved or ambiguous reference is reported and draws no edge |
| D8 | `graph.node.delete` removes its node's edges, plus `graph.edge.delete` and `graph.node.update` |
| D10 | Exit code 0 when the run worked and only problems are in the report |
| D12 | A document has a `revision` from `@typedblite/content-revision`; old documents get one on their next changed write |
| Q1 to Q5 | `documentation.ingest` with one `path`; a missing file refused; the front matter's title first; nodes carry the revision; the palette defaults to `docs/` |

D2, D4, D6, D9 and D11 follow from those and were accepted with them.

## What was measured

- **Every row of the "what exists" table held** against `main` at `ef251f8`. No operation, field or behaviour had changed
  since the table was written.
- **The two experiments behind ADR-016 were re-run and gave the same answers.** Deleting a node leaves its edges, and a
  relation can be deleted directly. Re-applying a schema with extra attributes keeps an existing store's rows.
- **The front-matter survey moved:** 94 of 120 files under `docs/` (the table said 92 of 118; ADR-016 and the feature
  document are the two new ones). The keys are unchanged and every value is a scalar or an inline list. Statuses seen:
  `complete` 76, `accepted` 13, `active` 2, `in-progress` 2, `proposed` 1.
- **Two traps found while reading.** The word "revision" appears in `document.ts`, but it is the engine's retained
  change-log revisions (compaction), not a document field, so "no revision" stands. And a sidecar spec in
  `apps/data-store` sends `graph.list` as a throwaway request to prove the driver keeps answering after a bad one: it
  will still pass when `graph.list` exists, but its intent will be misleading.

## What was not measured

- **A peer on the old graph schema.** What a node that has not applied the new schema does with a replicated revision that
  names `node-facet`, `node-revision` or `edge-label` is not known. **Phase 03 tests two nodes before the schema ships.**
- **`document.update` as one transaction, and the document schema taking `doc-revision`.** The graph schema's equivalent was
  checked; the document store's was not. **Phase 02 proves both**, the first by killing a run part-way.

## What differed from the standard

The lifecycle standard has the feature document written on `feat/<feature>`. This feature's document and ADR were merged
into `main` first (#168 and #169), as planning documents, and `feat/doc-ingest` was cut afterwards from the `main` that
held them. So this branch carries only this phase's own changes. Nothing was lost, but the ordering is not the diagram's.

## For Phase 01

The extraction library, with no I/O and no framework: a new `libs/doc-ingest/domain`, which is an Nx project, a published
package (`release.projects` and `tools/publishable.mjs`, as ADR-015 S2 does for the stores), and NestJS-free. Only the
domain is created in Phase 01; the application and infrastructure libraries come in Phase 02.

What it holds (ADR-016 D2 to D7):

- the front-matter parser (scalars, inline lists including `[]`, `- item` lists; anything else is a named malformation), and
  the header-block fallback for a file with none;
- the path-to-kind rules, with front matter first, and the id rules;
- facets from keys (one per scalar, one per list item), and the closed list of reference keys;
- link extraction that ignores fenced code, and reference and link resolution against a set of known documents, where zero
  or several matches is a problem and not an edge.

The sweep over this repository's `docs/` is the proof: every file extracts, every `status` is in the vocabulary the test
owns, every `kind` is one of the store's, and the count by kind is asserted. **Check it fails** by name for a wrong status,
a wrong kind and an unknown reference key. The five statuses above are the starting vocabulary.
