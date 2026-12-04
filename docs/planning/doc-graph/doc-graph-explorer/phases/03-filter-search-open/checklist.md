---
kind: checklist
status: complete
feature: doc-graph-explorer
phase: 03-filter-search-open
---

# Phase 03 — Filter, search, detail, open the file

**Branch:** `phase/doc-graph-explorer/03-filter-search-open`, from `feat/doc-graph-explorer` · **Opened:** 2026-12-04 ·
**Feature:** [Doc-Graph Explorer](../../doc-graph-explorer.feature.md) · **Decisions:** [ADR-018](../../../../../architecture/adr-018-the-doc-graph-explorer-is-its-own-panel-over-the-data-store.md) D3, D4

**Goal.** Filter the drawn graph by the facets its nodes carry (`kind`, `status`, `tags`, `date`, and whatever else is present), search
the content through `document.search` and highlight the matches, show a document's facets and neighbours with a way to follow an edge,
and open the file behind a node, refusing a path that is absolute or climbs out of the project.

## Process

- [x] Cut this branch from `feat/doc-graph-explorer` (at `fcedf4c`)

## Pure logic (specs)

- [x] Facets: the options a graph offers (each name, its values, counts), and a filter that keeps exactly the nodes whose facets match
      (every name selected must match, any of its values); a facet name the explorer has never seen is offered like any other
- [x] The search keeps what the filter keeps: hits are intersected with the nodes the filter shows, and a store refusal is reported, not thrown
- [x] A document's detail: its facets and its neighbours in and out, with each edge's label, among the nodes that were read
- [x] **The path check** (feature invariant 4): a path that is absolute (POSIX, Windows drive, UNC), climbs out with `..`, is empty, or holds a
      NUL is refused; a path inside the project resolves to it
- [x] What a webview may post (`filter`, `search`, `select`, `open`) is checked

## The panel and the commands

- [x] The reader accepts `document.get` and `document.search` beside the four it had, and still only queries
- [x] The panel: a facet filter, a search box, the matches highlighted, a detail pane with neighbours that can be followed and an Open file button
- [x] The extension computes the focus (what shows, what is highlighted, what is selected) and the detail; the panel applies them
- [x] Opening a node opens the file in the editor; a document whose file is gone says so

## Proof

- [x] e2e: a filter keeps exactly the nodes whose facets match; a search highlights the matching nodes and the filter narrows it; selecting a node reports its
      neighbours; opening a node opens the file in the editor
- [x] Build, typecheck and test green for what is touched; conformance unchanged

## Outputs

- [x] `summary.md`, the feature doc's Phase Plan
- [x] Merged into `feat/doc-graph-explorer` (#193)
