---
kind: checklist
status: complete
feature: graph-explorer
phase: 03-schema
---

# Phase 03 — Schema

**Branch:** `phase/graph-explorer/03-schema`, from `feat/graph-explorer` · **Opened:** 2026-12-03 ·
**Feature:** [TypeQLite Graph Explorer](../../graph-explorer.feature.md) ·
**Governed by:** [ADR-017](../../../../../architecture/adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md)
D1, D2, D3, D6, D7, D8 · **Builds on:** [Phase 02](../02-run-and-results/summary.md)

**Goal.** With a store open, the user sees its schema two ways: a **tree** of types in the sidebar, and a **graph** of the types'
*declared* `sub`, `owns`, `relates` and `plays` edges in a panel. Both read the host's `schema.get`; neither interprets TypeQLite.
No host change: `schema.get` already answers the snapshot.

## Process

- [x] Cut `phase/graph-explorer/03-schema` from `feat/graph-explorer`
      *Evidence:* Cut at 46a1971.
- [x] Write this phase's decisions into `summary.md` as they are taken
      *Evidence:* summary.md: seven decisions.
- [x] 🔴 Every item below that a user can reach has an e2e case in this phase (ADR-017 D8), or this checklist says why it cannot
      *Evidence:* One case (35 passed, 0 failed): tree, graph, out-of-date, refresh, Rollback, close. Not reachable from the extension API, so not asserted: the tree's icons and the graph's pixels (what each was given is asserted through the state command).
- [x] 🔴 The conformance run is never touched: nothing under `libs/conformance`, `libs/runtime`, `libs/language`, `libs/node-host`
      *Evidence:* git diff feat/graph-explorer touches none of them.
- [ ] Look into why `typedblite-runtime`'s specs are type-checked by no target: done as its own change after this phase merges (see summary, "For what follows")

## The schema model (pure, ADR-017 D7)

- [x] `schemaGraph(snapshot)`: types, attributes and roles as nodes; a `sub`, `owns`, `relates` or `plays` edge for **each declared
      fact and no other** (ADR-017 D6): a subtype does not get its parent's `owns`
      *Evidence:* libs/explorer/src/schema.ts: a node for each type, attribute and role, an edge for each snapshot fact.
- [x] `schemaTree(snapshot)`: groups (entities, relations, attributes), subtypes nested under their parent, each type's declared
      `owns`, `relates` and `plays` as children, annotations and value types as descriptions
      *Evidence:* schema.ts: groups with counts, subtypes nested, owns/relates/plays under each type, value types and annotations as descriptions.
- [x] Specs over a fixture captured from a real host's `schema.get`: edges equal the declared facts exactly, an inherited edge is
      absent; a mutation that adds inherited edges fails by name
      *Evidence:* test/schema.test.ts over fixtures/schema.json (captured by capture-schema.mjs). Mutation: adding inherited owns edges failed three specs by name.
- [x] The empty schema, an abstract type and an attribute that subtypes an attribute
      *Evidence:* Fixture has @abstract person, @key, `nick sub name`; the empty snapshot is its own spec.

## The extension

- [x] `ExplorerSession.schema()` reads `schema.get` for the open store; a closed session refuses as `NoStoreError`
      *Evidence:* explorer-session.ts: schema(), plus `schemaStale` in the state; 5 specs.
- [x] A **tree view** in the Explorer sidebar, shown while a store is open, loaded on open and on **Refresh** only (ADR-017 D3); a
      statement that changed the schema marks the view *out of date* and does not reload it
      *Evidence:* schema-view.ts; view `when` storeOpen so nothing activates the extension for it; `loads` counter proves no reload.
- [x] A **schema graph panel** (Cytoscape.js in the webview, first use of D2), opened by a command; a message protocol shared with
      the extension; it draws what it is sent
      *Evidence:* webview/schema-graph.ts (1 MB unminified bundle), ToSchemaPanel/FromSchemaPanel/isFromSchemaPanel, Cytoscape in the third-party notices.
- [x] e2e: open a store with the workspace's schema, read the tree and the graph through the state command, assert the declared edges
      and no inherited ones; run a `define`, see the view out of date, Refresh, see the new type
      *Evidence:* e2e case in suite.ts. It defines the schema by statement, not the workspace's files (the e2e workspace holds deliberately invalid ones).

## Close

- [x] Docs: `AGENTS.md`, the extension README and CHANGELOG
      *Evidence:* AGENTS.md, apps/vscode README and CHANGELOG.
- [x] Exit gate: clean-tree `npm run gate` (without `CI=true`), `npm run check-packages`, coverage floor
      *Evidence:* gate passed, 14 of 14 (test 324s, VS Code e2e 35 cases). Package contents step covers check-packages.
- [x] `summary.md`; feature-doc Phase Plan row 03 → Complete with link
