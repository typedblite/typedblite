---
kind: checklist
status: in-progress
feature: graph-explorer
phase: 04-answer-graph
---

# Phase 04 — Answer graph

**Branch:** `phase/graph-explorer/04-answer-graph`, from `feat/graph-explorer` · **Opened:** 2026-12-03 ·
**Feature:** [TypeQLite Graph Explorer](../../graph-explorer.feature.md) ·
**Governed by:** [ADR-017](../../../../../architecture/adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md)
D1, D2, D4, D7, D8 · **Builds on:** [Phase 02](../02-run-and-results/summary.md), [Phase 03](../03-schema/summary.md)

**Goal.** The results panel gains a **Graph** view beside Log, Table and Raw: the things an answer holds as nodes (shapes by kind), the
roles that link them labelled, zoom, pan and drag, a neighbourhood highlighted on click, and a search by iid, value, type or label.
The host already answers structured `cells` (Phase 02); no host change.

## Process

- [ ] Cut `phase/graph-explorer/04-answer-graph` from `feat/graph-explorer`
- [ ] Write this phase's decisions into `summary.md` as they are taken
- [ ] 🔴 Every item below that a user can reach has an e2e case in this phase (ADR-017 D8), or this checklist says why it cannot
- [ ] 🔴 The conformance run is never touched: nothing under `libs/conformance`, `libs/runtime`, `libs/language`, `libs/node-host`

## The answer graph model (pure, ADR-017 D7)

- [ ] `answerGraph(cells, options)`: each entity, relation and attribute gives **one** node however many rows it is in; an attribute is
      keyed by `(type, value)` (ADR-006: it has no iid); a relation, a role and a player in one row give a `links` edge labelled with
      the role; an attribute in a row with exactly one thing gives a `has` edge. An edge the answer does not say is **not drawn**
- [ ] A bound (invariant 4): at most `nodeLimit` nodes (default 500) are drawn, the rest counted as `hiddenNodes`, and no edge ends on
      an undrawn node
- [ ] `neighbourhood(graph, id)` and `searchGraph(graph, text)`: pure, with specs; search by iid, value, type or label
- [ ] Specs over `fixtures/runs.json` (real host answers) and hand-made rows: the role query gives the links, the read gives the has,
      a row with two things gives no has edge; *Checked to fail:* a mutation that keys an attribute by value alone merges two
      attribute types and fails by name

## The panel

- [ ] `ResultsView` gains `graph`; `ResultsModel.graph` is present when the answer holds things; `renderResults` draws the tab, a
      search box, the counts (hidden nodes) and a legend, escaped
- [ ] Messages (`isFromPanel`, `ToPanel`): `select` and `search` from the panel, `focus` back; the extension computes the focus with the
      pure functions and the webview only applies it
- [ ] The webview draws with Cytoscape.js: rounded rectangles for entities, diamonds for relations, ellipses for attributes, roles
      labelled on the edge, zoom, pan, drag, neighbourhood highlight on click, matches highlighted on search
- [ ] e2e: run the role query and the has query, assert the graph in the panel's model (nodes, shapes' kinds, links labelled with their
      roles, has edges, an attribute node once); select a node and see its neighbourhood, search and see the matches

## Close

- [ ] Docs: `AGENTS.md`, the extension README and CHANGELOG
- [ ] Exit gate: clean-tree `npm run gate` (without `CI=true`), `npm run check-packages`, coverage floor
- [ ] `summary.md`; feature-doc Phase Plan row 04 → Complete with link
