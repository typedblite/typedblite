---
kind: checklist
status: complete
feature: doc-graph-explorer
phase: 02-draw
---

# Phase 02 — The documentation graph

**Branch:** `phase/doc-graph-explorer/02-draw`, from `feat/doc-graph-explorer` · **Opened:** 2026-12-04 ·
**Feature:** [Doc-Graph Explorer](../../doc-graph-explorer.feature.md) · **Decisions:** [ADR-018](../../../../../architecture/adr-018-the-doc-graph-explorer-is-its-own-panel-over-the-data-store.md) D1

**Goal.** Draw what Phase 01 reads, in a Doc-Graph panel of its own: a document is a node coloured by its `kind`, an edge carries its
label, with pan, zoom and drag, the node cap and the count of what was not drawn, and a legend. The model is a pure function.

## Process

- [x] Cut this branch from `feat/doc-graph-explorer` (at `2c84cea`)

## The model (pure, specs)

- [x] `graphModel`: nodes coloured by the `kind` facet, edges with their labels, a legend, the notices (what the node limit and the edge
      filter left out); a kind the explorer has never seen gets a colour like any other; a node with no kind, and a graph with no facets
      at all, get the neutral one
      *Evidence:* `src/doc-graph/model.ts`, `test/doc-graph-model.test.ts` (9 specs); reading the wrong facet and unsorted colours each fail specs.
- [x] The messages between the panel and the extension, and the check of what a webview posts (it is outside the extension's trust)
      *Evidence:* `src/doc-graph/protocol.ts`, `test/doc-graph-protocol.test.ts`.
- [x] The panel's page: one script by nonce, a Content Security Policy that allows nothing else

## The panel

- [x] A webview script that draws the model with Cytoscape (a third copy, ADR-018 D1), pans, zooms and drags, and tells the extension what it drew
      *Evidence:* `src/doc-graph/webview/doc-graph.ts`. Cytoscape's defaults pan, zoom and drag; no pixel test (ADR-017 D7).
- [x] Bundled to `out/doc-graph/`, credited in the third-party notices, and in the `.vsix`
      *Evidence:* `esbuild.mjs`, `project.json` (the notices command); the packaged script is 442.8 KB. The packaged-file assertion is Phase 05's e2e.
- [x] `typedblite.docGraph.open` opens the panel, and a refresh redraws it; `typedblite.docGraph.state` reports what it was sent and what it drew

## Proof

- [x] e2e: the panel opens for a fixture project, and what it drew is the model: node and edge counts, a colour for each kind, labelled edges,
      and the undrawn count with a node limit of one
      *Evidence:* `nx run typeqlite-vscode:e2e`: 41 passed, 0 failed. (The limit in the case is two, not one: it leaves two documents out and one link.)
- [x] Build, typecheck and test green for what is touched; conformance unchanged
      *Evidence:* typecheck and the extension's 295 tests pass; no engine file is touched. The full gate runs in CI.

## Outputs

- [x] `summary.md`, the feature doc's Phase Plan
- [x] Merged into `feat/doc-graph-explorer` (PR #192, `e3f85bd`, 2026-12-04)
