---
kind: checklist
status: in-progress
feature: graph-explorer
phase: 05-exploring
---

# Phase 05 — Exploring

**Branch:** `phase/graph-explorer/05-exploring`, from `feat/graph-explorer` · **Opened:** 2026-12-03 ·
**Feature:** [TypeQLite Graph Explorer](../../graph-explorer.feature.md) ·
**Governed by:** [ADR-017](../../../../../architecture/adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md)
D1, D5, D7, D8 · **Builds on:** [Phase 04](../04-answer-graph/summary.md)

**Goal.** From a node in the Graph, load its attributes, the relations it plays in, or a relation's players, for that node or for every
node of its type, each as an iid-pinned (or type-wide) TypeQLite query with a limit, shown in the Log; browse the instances of a type;
open the detail of one thing. Every expansion is a read and says what it did not load.

## Process

- [ ] Cut `phase/graph-explorer/05-exploring` from `feat/graph-explorer`
- [ ] Write this phase's decisions into `summary.md` as they are taken
- [ ] 🔴 Every item below that a user can reach has an e2e case in this phase (ADR-017 D8), or this checklist says why it cannot
- [ ] 🔴 The conformance run is never touched: nothing under `libs/conformance`, `libs/runtime`, `libs/language`, `libs/node-host`
- [ ] 🔴 An expansion is always a read (invariant 3): it never opens a transaction and never writes, in either mode

## The pure functions (ADR-017 D7)

- [ ] `expansionQuery(node, what, scope, limit)`: the TypeQLite for attributes, relations and links, pinned by iid (`scope: node`) or by
      type (`scope: type`), always with a `limit`; an iid or a type that is not what the engine gave is refused, never interpolated
- [ ] `expansionChoices(node)`: what a node of each kind offers (an attribute offers none; only a relation offers links)
- [ ] `mergeGraphs(base, added, limit)`: union by id, no duplicate node or edge, the bound kept and what was not drawn counted
- [ ] `detailOf(node, answers)` and `renderDetail`: a thing's attributes, the relations it plays in with its role, a relation's players;
      escaped
- [ ] `browseStatement(type, limit)`: instances of a type, with a limit
- [ ] Specs over real host answers (the queries run against the built host in `host.test.ts`, so a query that does not parse fails
      there); *Checked to fail:* dropping the `limit` fails a spec by name

## The extension

- [ ] `ExplorerSession.runRaw` and `expand`: runs the query, takes at most `limit` rows and says if more exist, merges into the model's
      graph, and appends the query and what it added to the Log
- [ ] Messages `expand` and `detail` (validated), `detail` back; the extension runs them and the panel only shows them
- [ ] The webview: a node's context menu (`expansionChoices`) and double-click for the detail; the detail beside the graph
- [ ] **Browse by type**: a palette command with a pick of the store's types, and an inline action on a type in the schema tree
- [ ] e2e: expand attributes and relations of a node, of every node of its type, past the limit (the Log says more exist); the detail
      of a thing and of a relation; browse a type from the command and from the tree item's argument; the Log shows each query

## Close

- [ ] Docs: `AGENTS.md`, the extension README and CHANGELOG
- [ ] Exit gate: clean-tree `npm run gate` (without `CI=true`), `npm run check-packages`, coverage floor
- [ ] `summary.md`; feature-doc Phase Plan row 05 → Complete with link
