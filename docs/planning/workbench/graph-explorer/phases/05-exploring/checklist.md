---
kind: checklist
status: complete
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

- [x] Cut `phase/graph-explorer/05-exploring` from `feat/graph-explorer`
      *Evidence:* Cut at 0b34910 (after #184's record).
- [x] Write this phase's decisions into `summary.md` as they are taken
      *Evidence:* summary.md: eight decisions.
- [x] 🔴 Every item below that a user can reach has an e2e case in this phase (ADR-017 D8), or this checklist says why it cannot
      *Evidence:* One case (37 passed, 0 failed): expand attributes, relations and links for a node and for a type, the Log's statements, the limit and its message, the detail of a thing and a relation, browse from a name and from a tree item. Not reachable from the extension API: the context menu, double-click and the tree's inline icon. Loaded in a browser by hand: the menu offers each node its choices, a choice posts `expand`, the detail opens and the graph resizes.
- [x] 🔴 The conformance run is never touched: nothing under `libs/conformance`, `libs/runtime`, `libs/language`, `libs/node-host`
      *Evidence:* git diff feat/graph-explorer touches none of them.
- [x] 🔴 An expansion is always a read (invariant 3): it never opens a transaction and never writes, in either mode
      *Evidence:* host.test.ts runs expansions in manual mode against the real host: nothing uncommitted, nothing written after Rollback; expansionQuery spec: every statement starts `match` and holds no write keyword; explorer-session spec: no transaction opened.

## The pure functions (ADR-017 D7)

- [x] `expansionQuery(node, what, scope, limit)`: the TypeQLite for attributes, relations and links, pinned by iid (`scope: node`) or by
      type (`scope: type`), always with a `limit`; an iid or a type that is not what the engine gave is refused, never interpolated
      *Evidence:* expansion.ts; 10 specs. Mutation: dropping the limit failed three specs by name. A hostile iid or type name is refused (spec).
- [x] `expansionChoices(node)`: what a node of each kind offers (an attribute offers none; only a relation offers links)
      *Evidence:* expansion.ts, spec.
- [x] `mergeGraphs(base, added, limit)`: union by id, no duplicate node or edge, the bound kept and what was not drawn counted
      *Evidence:* expansion.ts, specs: union by id, idempotent, bound kept, hidden counted.
- [x] `detailOf(node, answers)` and `renderDetail`: a thing's attributes, the relations it plays in with its role, a relation's players;
      escaped
      *Evidence:* detail.ts and render.ts renderDetail; specs incl. a hostile value.
- [x] `browseStatement(type, limit)`: instances of a type, with a limit
      *Evidence:* expansion.ts, spec.
- [x] Specs over real host answers (the queries run against the built host in `host.test.ts`, so a query that does not parse fails
      there); *Checked to fail:* dropping the `limit` fails a spec by name
      *Evidence:* host.test.ts 'exploring over the real host': every query runs against the built host.

## The extension

- [x] `ExplorerSession.runRaw` and `expand`: runs the query, takes at most `limit` rows and says if more exist, merges into the model's
      graph, and appends the query and what it added to the Log
      *Evidence:* explorer-session.ts: runRaw, expand, detail; 6 fake-host specs + 6 real-host specs.
- [x] Messages `expand` and `detail` (validated), `detail` back; the extension runs them and the panel only shows them
      *Evidence:* protocol.ts, validated (what and scope from fixed lists, ids bounded); register.ts runs them one after another.
- [x] The webview: a node's context menu (`expansionChoices`) and double-click for the detail; the detail beside the graph
      *Evidence:* webview/panel.ts menu (text, never markup) and answer-draw.ts handlers; the graph is not redrawn when only the Log changed.
- [x] **Browse by type**: a palette command with a pick of the store's types, and an inline action on a type in the schema tree
      *Evidence:* BROWSE_COMMAND with a pick of the store's types, inline search icon on a type item (contextValue 'type').
- [x] e2e: expand attributes and relations of a node, of every node of its type, past the limit (the Log says more exist); the detail
      of a thing and of a relation; browse a type from the command and from the tree item's argument; the Log shows each query
      *Evidence:* e2e case (above).

## Close

- [x] Docs: `AGENTS.md`, the extension README and CHANGELOG
      *Evidence:* AGENTS.md, apps/vscode README and CHANGELOG.
- [x] Exit gate: clean-tree `npm run gate` (without `CI=true`), `npm run check-packages`, coverage floor
      *Evidence:* gate passed, 14 of 14, first run.
- [x] `summary.md`; feature-doc Phase Plan row 05 → Complete with link
