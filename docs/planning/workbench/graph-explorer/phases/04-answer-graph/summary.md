---
kind: summary
status: complete
feature: graph-explorer
phase: 04-answer-graph
---

# Phase 04 — Answer graph: summary

**Branch:** `phase/graph-explorer/04-answer-graph` · **Governed by:** ADR-017 D1, D2, D4, D7, D8 · **Checklist:** [checklist](checklist.md)

## What was delivered

The results panel has a **Graph** tab beside Log, Table and Raw. Each entity (rounded rectangle), relation (diamond) and attribute
(ellipse) an answer holds is one node; `links` edges carry the role's name, `has` edges are dashed. Zoom, pan and drag work; a click
highlights a node's neighbourhood and the search box highlights nodes by iid, value, type or label. No host change; the host's
structured `cells` (Phase 02) carry everything it needs, and nothing under `libs/runtime` moved.

## Decisions

1. **An edge is drawn only where one row of the answer says it.** The explorer cannot read a statement to learn which `has` or
   `links` it asked for (that is defining TypeQLite in the extension, invariant 5), and it will not guess from the schema (inheritance
   again). So: a relation, one role and other things in a row give `links` edges, labelled with the role; one thing and its
   attributes in a row give `has` edges. A row with two things and an attribute draws the attribute and joins it to neither. The
   alternative, joining every attribute to every thing in its row, would draw edges that are not there. An expansion (Phase 05)
   asks about one pinned node, so it will know the owner.
2. **A node is one thing however many rows it is in.** A thing's id is its iid; an attribute has no iid (ADR-006), so its id is
   `attribute:<type>:<value>`. Keying by value alone would merge the name `Ada` and the nick `Ada`: a mutation that did failed four
   specs by name.
3. **A bound** (invariant 4): at most `typedblite.explorer.nodeLimit` (500, 1 to 10,000) nodes are drawn, no edge ends on an undrawn
   node, and the count and the Log say how many were not drawn.
4. **The extension decides what is highlighted; the panel applies it.** The webview posts `select` (a node, or `null` for the
   background) and `search` (text, at most 200 characters); the extension computes the focus with `neighbourhood` and `searchGraph`
   and posts `focus` back. That puts the highlight in the tested pure functions and lets an e2e case reach it through the same handlers
   as a click (`typedblite.explorer.graph.select` and `.search`, hidden from the palette).
5. **The Graph tab's HTML shows no value from the store.** It is a search box, counts, a host element and a legend; the nodes' labels
   are drawn on Cytoscape's canvas, so a thing named `<script>` is pixels.
6. **Cytoscape's `width: label` is deprecated**, so a node's width is computed from its label. Found by loading the real drawing
   code in a browser (the e2e API cannot see pixels); the schema graph (Phase 03) had the same call and is fixed too. The custom
   `wheelSensitivity`, which Cytoscape warns about, is not set.
7. **The results panel's bundle now carries Cytoscape** (about 1 MB unminified), as the schema panel's already does. Phase 07 measures
   the packaged size.

8. **A flake in Phase 02's e2e case, found by the gate and fixed.** The case set `editor.selection` and ran at once. Setting it is
   applied in the extension host and sent to the window, which echoes it back; under load an echo of an earlier assignment can arrive
   after a later one and put the cursor back, so Run read the old place and ran the wrong statement (it failed in the gate, and in one
   of two runs with 48 busy loops competing for the CPU, and never in five quiet runs). `placeCursor` in `e2e/suite.ts` sets the
   cursor and waits until it stays there; three runs under the same load then passed. Not a product bug: a person's cursor is
   the real one.

## Not done, and why

- **Pixels, the real click and the typed key** are not reachable from the extension API; what each does is asserted through the
  messages' handlers, and the drawing was looked at once in a browser.
- **A fetch's documents and computed values** draw nothing: they hold no things.
- **Node details, expansions and browsing by type** are Phase 05.

## For Phase 05

- An expansion's rows go through `answerGraph` too, but with the owner pinned, so its edges can be stated: add an option that gives
  the pinned node and the edge kind, rather than a second graph builder. Merge by node id into the drawing the panel holds.
- The panel keeps no graph between answers today (a new run replaces it and clears the highlight). Merging needs the model to
  accumulate, and a "clear" to start over.
