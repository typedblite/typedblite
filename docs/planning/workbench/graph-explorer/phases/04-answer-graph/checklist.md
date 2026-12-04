---
kind: checklist
status: complete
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

- [x] Cut `phase/graph-explorer/04-answer-graph` from `feat/graph-explorer`
      *Evidence:* Cut at 0387632 (after #183).
- [x] Write this phase's decisions into `summary.md` as they are taken
      *Evidence:* summary.md: seven decisions.
- [x] 🔴 Every item below that a user can reach has an e2e case in this phase (ADR-017 D8), or this checklist says why it cannot
      *Evidence:* One case (36 passed, 0 failed): the relation and the has queries' graphs, a count and a refusal drawing nothing, select and search through the handlers a click reaches. Not reachable from the extension API: the canvas's pixels, the real click and the typed key. Smoke-tested by hand in a browser (shapes, role labels, dashed has edges, dim and hit): no error, no deprecation.
- [x] 🔴 The conformance run is never touched: nothing under `libs/conformance`, `libs/runtime`, `libs/language`, `libs/node-host`
      *Evidence:* git diff feat/graph-explorer touches none of them.

## The answer graph model (pure, ADR-017 D7)

- [x] `answerGraph(cells, options)`: each entity, relation and attribute gives **one** node however many rows it is in; an attribute is
      keyed by `(type, value)` (ADR-006: it has no iid); a relation, a role and a player in one row give a `links` edge labelled with
      the role; an attribute in a row with exactly one thing gives a `has` edge. An edge the answer does not say is **not drawn**
      *Evidence:* libs/explorer/src/answer-graph.ts, 24 specs over runs.json and hand-made rows. Mutation: keying an attribute by value alone failed four specs by name.
- [x] A bound (invariant 4): at most `nodeLimit` nodes (default 500) are drawn, the rest counted as `hiddenNodes`, and no edge ends on
      an undrawn node
      *Evidence:* nodeLimit option (500), hiddenNodes, edges dropped with their nodes; the Log says it. Specs.
- [x] `neighbourhood(graph, id)` and `searchGraph(graph, text)`: pure, with specs; search by iid, value, type or label
      *Evidence:* answer-graph.ts, specs: one edge away only, unknown id empty, search by value, type, label, iid, case-insensitive, blank matches nothing.
- [x] Specs over `fixtures/runs.json` (real host answers) and hand-made rows: the role query gives the links, the read gives the has,
      a row with two things gives no has edge; *Checked to fail:* a mutation that keys an attribute by value alone merges two
      attribute types and fails by name
      *Evidence:* answer-graph.test.ts (above).

## The panel

- [x] `ResultsView` gains `graph`; `ResultsModel.graph` is present when the answer holds things; `renderResults` draws the tab, a
      search box, the counts (hidden nodes) and a legend, escaped
      *Evidence:* render.ts graphHtml (search box, counts incl. not drawn, host element, legend); results.ts adds graph; no value from the store is rendered in the Graph tab (the canvas draws it).
- [x] Messages (`isFromPanel`, `ToPanel`): `select` and `search` from the panel, `focus` back; the extension computes the focus with the
      pure functions and the webview only applies it
      *Evidence:* protocol.ts: select, search (length-bounded) from the panel, focus back; register.ts computes the focus.
- [x] The webview draws with Cytoscape.js: rounded rectangles for entities, diamonds for relations, ellipses for attributes, roles
      labelled on the edge, zoom, pan, drag, neighbourhood highlight on click, matches highlighted on search
      *Evidence:* webview/answer-draw.ts (Cytoscape): round-rectangle, diamond, ellipse, dashed has, labelled links, dim/hit.
- [x] e2e: run the role query and the has query, assert the graph in the panel's model (nodes, shapes' kinds, links labelled with their
      roles, has edges, an attribute node once); select a node and see its neighbourhood, search and see the matches
      *Evidence:* e2e case in suite.ts (above).

## Close

- [x] Docs: `AGENTS.md`, the extension README and CHANGELOG
      *Evidence:* AGENTS.md, apps/vscode README and CHANGELOG.
- [x] Exit gate: clean-tree `npm run gate` (without `CI=true`), `npm run check-packages`, coverage floor
      *Evidence:* gate passed, 14 of 14, on the second run: the first failed in VS Code e2e on a cursor race in Phase 02's case (summary decision 8), fixed.
- [x] `summary.md`; feature-doc Phase Plan row 04 → Complete with link
