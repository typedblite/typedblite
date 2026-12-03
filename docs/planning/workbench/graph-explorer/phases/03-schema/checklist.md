---
kind: checklist
status: in-progress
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

- [ ] Cut `phase/graph-explorer/03-schema` from `feat/graph-explorer`
- [ ] Write this phase's decisions into `summary.md` as they are taken
- [ ] 🔴 Every item below that a user can reach has an e2e case in this phase (ADR-017 D8), or this checklist says why it cannot
- [ ] 🔴 The conformance run is never touched: nothing under `libs/conformance`, `libs/runtime`, `libs/language`, `libs/node-host`
- [ ] Look into why `typedblite-runtime`'s specs are type-checked by no target (the user's second request); its own change, its own commit

## The schema model (pure, ADR-017 D7)

- [ ] `schemaGraph(snapshot)`: types, attributes and roles as nodes; a `sub`, `owns`, `relates` or `plays` edge for **each declared
      fact and no other** (ADR-017 D6): a subtype does not get its parent's `owns`
- [ ] `schemaTree(snapshot)`: groups (entities, relations, attributes), subtypes nested under their parent, each type's declared
      `owns`, `relates` and `plays` as children, annotations and value types as descriptions
- [ ] Specs over a fixture captured from a real host's `schema.get`: edges equal the declared facts exactly, an inherited edge is
      absent; a mutation that adds inherited edges fails by name
- [ ] The empty schema, an abstract type and an attribute that subtypes an attribute

## The extension

- [ ] `ExplorerSession.schema()` reads `schema.get` for the open store; a closed session refuses as `NoStoreError`
- [ ] A **tree view** in the Explorer sidebar, shown while a store is open, loaded on open and on **Refresh** only (ADR-017 D3); a
      statement that changed the schema marks the view *out of date* and does not reload it
- [ ] A **schema graph panel** (Cytoscape.js in the webview, first use of D2), opened by a command; a message protocol shared with
      the extension; it draws what it is sent
- [ ] e2e: open a store with the workspace's schema, read the tree and the graph through the state command, assert the declared edges
      and no inherited ones; run a `define`, see the view out of date, Refresh, see the new type

## Close

- [ ] Docs: `AGENTS.md`, the extension README and CHANGELOG
- [ ] Exit gate: clean-tree `npm run gate` (without `CI=true`), `npm run check-packages`, coverage floor
- [ ] `summary.md`; feature-doc Phase Plan row 03 → Complete with link
