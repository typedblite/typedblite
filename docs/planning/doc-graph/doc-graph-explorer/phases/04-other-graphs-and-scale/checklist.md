---
kind: checklist
status: complete
feature: doc-graph-explorer
phase: 04-other-graphs-and-scale
---

# Phase 04 — Any graph in the store, and the size bound at scale

**Branch:** `phase/doc-graph-explorer/04-other-graphs-and-scale`, from `feat/doc-graph-explorer` · **Opened:** 2026-12-04 ·
**Feature:** [Doc-Graph Explorer](../../doc-graph-explorer.feature.md) · **Decisions:** [ADR-018](../../../../../architecture/adr-018-the-doc-graph-explorer-is-its-own-panel-over-the-data-store.md) D6

**Goal.** Read any graph of the store, not only Documentation, with a picker; draw labels and kinds the explorer has never seen neutrally;
measure the 5,000-node case and decide D6 on the numbers.

## Measure

- [x] `read-cost.mjs`: the explorer's read at 5,000 nodes; `layout-cost.mjs`: the layout at 500 to 5,000 nodes

## Build

- [x] `readStore` takes a `graphId`; with none it reads Documentation, else the first graph by id; a store with graphs and no documents is read
- [x] The model carries every graph; the panel shows a picker when there are two or more; picking reads that graph
- [x] Nodes and edges are read in the fewest requests (D6, measured); the layout is chosen by size
- [x] Node limit setting maximum is 5,000

## Proof

- [x] Specs for the graph choice, the request count, the layout rule and the new message; e2e for a store with no Documentation graph (43 passed)

## Outputs

- [x] `summary.md`, ADR-018 amendment, the feature doc's Phase Plan
- [x] Merged into `feat/doc-graph-explorer` (#194)
