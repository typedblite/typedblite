---
kind: checklist
status: complete
feature: doc-graph-explorer
phase: 00-scope-and-adr
---

# Phase 00 — Scope, the open questions answered, ADR-018, the table re-verified

**Branch:** `phase/doc-graph-explorer/00-scope-and-adr`, from `feat/doc-graph-explorer` · **Opened:** 2026-12-04 ·
**Feature:** [Doc-Graph Explorer](../../doc-graph-explorer.feature.md)

**Goal.** Answer the feature's seven open questions, check the "what exists" table against `main`, and measure the cost of
`graph.node.list`, so Phase 01 has nothing left to decide. This phase writes no product code.

## Process

- [x] Cut this branch from `feat/doc-graph-explorer` (at `3889931`, which has `main` at `d42162a`)

## Re-verify what exists

- [x] The data store's operations: **17**, with `document.list` and `graph.list` paged and `graph.node.list` and `graph.edge.list`
      not (README, "Operations")
- [x] `DataStoreClient` (`apps/vscode/src/data-store`): one sidecar per project root, started with `--root`, as the table says
- [x] A node's id is its `documentId`, an edge's id is `<from>|<label>|<to>` (`ingest-documentation.handler.ts`)

## Measurements (`measurements/`, against the built data store)

- [x] **The cost of reading a graph** through the sidecar, at 1,000 and 5,000 nodes
      *Evidence:* list-cost.mjs: 5,000 nodes and 6,662 edges: `graph.node.list` 284 ms (809 KiB), `graph.edge.list` 752 ms (795 KiB);
      1,000 nodes: 59 ms and 183 ms. Linear, so about 20 s and 32 MB at 100,000 (extrapolated, not measured).
- [x] A finding the script surfaced: **node ids are unique across the whole store**, not per graph (`@unique` on `node-id`), so a
      second graph cannot reuse a node id

## Decisions (founder, 2026-12-04)

- [x] Q1, panel: **a separate Doc-Graph panel**
- [x] Q2, bounding: **page `graph.node.list` and `graph.edge.list` in the data store**
- [x] Q3, filters: **in the extension, over node facets**
- [x] Q4, a node's path: **fetch on click**
- [x] Q5, which store: **the first workspace folder with a marker**, a status-bar item, a command to choose another
- [x] Q6, an ADR: **a short ADR-018** for Q1 to Q5
- [x] Q7, release: **decide later**

## Outputs

- [x] ADR-018 drafted ([ADR-018](../../../../../architecture/adr-018-the-doc-graph-explorer-is-its-own-panel-over-the-data-store.md), now Accepted)
- [x] ADR-018 accepted by the founder (2026-12-04, as written)
- [x] The feature document updated: status, the Phase Plan, the Phase Intent, Deferred
- [x] `summary.md`
- [x] Merged into `feat/doc-graph-explorer` (PR #190, `889f418`, 2026-12-04)
