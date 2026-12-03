---
kind: checklist
status: complete
feature: doc-ingest
phase: 00-scope-and-adr
---

# Phase 00 — Scope, accept the ADR, and re-verify what exists

**Branch:** `phase/doc-ingest/00-scope-and-adr`, from `feat/doc-ingest` · **Opened:** 2026-12-02 ·
**Feature:** [Documentation Ingest](../../doc-ingest.feature.md)

**Goal.** Get ADR-016 accepted, answer the feature's five open questions, and check the feature document's "what exists"
table against `main`, so Phase 01 has nothing to decide and nothing stale to rely on. This phase writes no code.

## Process

- [x] Cut `feat/doc-ingest` from `main` (at `ef251f8`), and this branch from it

## Measurements

- [x] **What already exists, re-checked against `main` at `ef251f8`:** documents, graphs, deleting, schema changes, listing,
      revisions, transactions, the project name, the extension. Every row held.
- [x] **Deleting, re-run on a scratch store:** `graph.node.delete` leaves the node's edges behind, and deleting the relation
      with `delete $e` works
- [x] **Schema change, re-run on a scratch store:** re-applying the graph schema with two extra attributes and their `owns`
      to a store that held nodes and an edge succeeded, and kept the rows
- [x] **The front-matter survey, re-run over `docs/`:** 94 of 120 files carry front matter (the table said 92 of 118), keys
      unchanged, values only scalars and inline lists, and the statuses seen
- [~] Whether a peer that has not applied the new graph schema accepts a revision naming a new attribute: **not measured**.
      Handed to Phase 03
- [~] That a `document.update` kill leaves a document at its old or new content, and that the document schema takes
      `doc-revision` on an existing store: **not measured**. Handed to Phase 02

## Decisions

- [x] ADR-016 D1 to D12, accepted by the founder as written (2026-12-02)
- [x] The five open questions: the operation's name and shape, a missing file, the title, a node's revision, the palette's
      default folder (all answered 2026-12-02, each taking the recommendation)

## Outputs

- [x] [ADR-016](../../../../../architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md) accepted
      (merged into `main` in #169, before this branch was cut)
- [x] The feature document updated: status, the "what exists" table, the Phase Plan row, the Phase intent
- [x] `summary.md`
- [ ] Merged into `feat/doc-ingest`
