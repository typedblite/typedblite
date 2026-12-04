---
kind: checklist
status: complete
feature: doc-graph-explorer
phase: 01-open-a-store
---

# Phase 01 — Open a store

**Branch:** `phase/doc-graph-explorer/01-open-a-store`, from `feat/doc-graph-explorer` · **Opened:** 2026-12-04 ·
**Feature:** [Doc-Graph Explorer](../../doc-graph-explorer.feature.md) · **Decisions:** [ADR-018](../../../../../architecture/adr-018-the-doc-graph-explorer-is-its-own-panel-over-the-data-store.md)

**Goal.** Page the graph lists in the data store (D2), then open a store from the editor: the first workspace folder with a project
marker, or a directory the user chooses (D5), read through the sidecar into a bounded model, with the offer to ingest when it has no
documents. **No drawing**: the e2e asserts what was read.

## Process

- [x] Cut this branch from `feat/doc-graph-explorer` (at `f4588c0`)

## The data store: page the graph lists (ADR-018 D2)

- [x] `graph.node.list` and `graph.edge.list` take `limit` and `offset` and answer `{ nodes|edges, total, limit, offset }` in id order;
      with neither, the whole array as before, so no existing caller changes
      *Evidence:* `ListNodesQuery`/`ListEdgesQuery` take an optional page; the handler routes on it; `nodePage`/`edgePage` on the
      repository port and `TypeDBLiteGraphRepository`; the tool operations share `graph.list`'s checks.
- [x] Acceptance features, a Screenplay action each (`tools/check-acceptance.mjs`)
      *Evidence:* 7 new scenarios in `list-nodes.feature` and `list-edges.feature` (a page is a slice in id order, a page past the end is
      empty, only the graph's own nodes count, a limit of zero is refused): acceptance 86 to 93 scenarios, all passing.
- [x] Specs: the routing, the validation (zero limit, negative offset, a word, digit strings from a flag), the input schema agreeing with `validate`
      *Evidence:* `graph-store-application` 64 tests pass.
- [x] The README documents both, checked against the built binary (unpaged array, page, a missing graph, `--limit 0` exits 2)
- [x] Measured: what a page saves
      *Evidence:* `measurements/page-cost.mjs`, 5,000 nodes: the whole list 292 ms and 809 KiB, a page of 500 is 261 ms and 81 KiB, a page of
      50 is 256 ms and 8 KiB. **Bytes fall tenfold, time does not: the store still reads the whole graph.**

## The extension: open a store

- [x] A pure reading module: the first folder with a marker, `readStore` over an allow-listed reader (queries only), bounded by a node cap
      *Evidence:* `src/doc-graph/store.ts`.
- [x] Specs: it calls only queries; pages through `graph.list`; reads the Documentation graph; caps the nodes and reports the undrawn count;
      drops edges whose nodes were not read and counts them; an unknown graph name; an empty store
      *Evidence:* `test/doc-graph-store.test.ts`, 15 passing; removing the edge filter and removing the cap each fail a spec.
- [x] The commands (open a store, choose another directory) and the status-bar item; the offer to ingest an empty store; the offer to create a project
      *Evidence:* `src/doc-graph/register.ts`. The notifications' buttons are not asserted by the e2e (summary).
- [x] The explorer changes nothing: reading writes no document and no graph
      *Evidence:* the e2e reads an empty store and then finds 0 documents and 0 graphs, and opens a bare directory and finds no `.data` in it.
- [x] The manifest, the setting, the README
- [x] e2e: opens the Documentation graph of a fixture project through the bundled data store; an empty store offers the ingest and wrote nothing
      *Evidence:* `nx run typeqlite-vscode:e2e`: 40 passed, 0 failed.

## Outputs

- [ ] Build, typecheck and test green for what is touched; the gate; conformance unchanged at 1742 of 1756
- [x] `summary.md`, the feature doc's Phase Plan, ADR-018's note on D2 and D6
- [x] Merged into `feat/doc-graph-explorer` (PR #191, `04bd853`, 2026-12-04)
