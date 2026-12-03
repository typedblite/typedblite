---
kind: summary
status: complete
feature: graph-explorer
phase: 03-schema
---

# Phase 03 — Schema: summary

**Branch:** `phase/graph-explorer/03-schema` · **Governed by:** ADR-017 D1, D2, D3, D6, D7, D8 ·
**Checklist:** [checklist](checklist.md)

## What was delivered

With a store open, the Explorer sidebar shows **TypeDBLite Schema**, a tree of the store's types, and **Explorer: Show the Schema
Graph** opens a panel that draws their declared edges with Cytoscape.js. Both come from the host's `schema.get`; there is no host
change and nothing under `libs/runtime`, so the conformance run is untouched.

## Decisions

1. **Roles are nodes.** A role is not a type, so `employment:employee` is a node of its own: `relates` runs relation to role and
   `plays` runs player to role. That draws exactly what the snapshot says, and a role two types play shows as one node with two edges.
2. **Declared edges only, by construction** (ADR-017 D6). `schemaGraph` makes one edge per fact in the snapshot and never works
   out inheritance. A mutation that added inherited `owns` edges failed three specs by name.
3. **The fixture is a real host's answer** (`fixtures/capture-schema.mjs` → `schema.json`), with an abstract type, `@key`, a
   subtype that owns one attribute of its own and inherits another, and an attribute that subtypes an attribute.
4. **Reload only when asked** (ADR-017 D3). The schema is read when a store opens and on Refresh. A `define` sets
   `state.schemaStale` and the view says *out of date: refresh*. A Rollback that undoes a `define` the view had already shown sets it
   again. A `loads` counter in the state lets the e2e case prove nothing reloaded by itself.
5. **The view exists only while a store is open** (`when: typedblite.explorer.storeOpen`), so an always-visible Explorer view does
   not activate the extension in every workspace.
6. **Cytoscape.js 3.35 is a devDependency of the extension, bundled into the webview**, so the `.vsix` still needs no `node_modules`.
   The webview's metafile feeds `ThirdPartyNotices.txt`. The unminified bundle is 1 MB; Phase 07 measures the packaged size.
7. **The e2e case defines its schema by statement.** The e2e workspace's `.typeqlite` files include deliberately invalid ones, so
   "open with the workspace's schema" is not usable there. The tree and the graph are read through `typedblite.explorer.state`.

## Not done, and why

- **Flat versus hierarchical view, Find, and the schema as text**, which Studio's schema pane has. The tree view has VS Code's own
  type-to-find. The others are not needed to read a schema; recorded in the feature doc's Deferred list.
- **Graph pixels and the tree's icons** are not reachable from the extension API; what each was given is asserted.

## For what follows

- **`typedblite-runtime`'s specs are compiled by no `typecheck` target.** Looked at: a spec tsconfig over `src` and `test` finds
  44 errors in 22 specs (mostly `string | MarkupContent` hover values used as strings, relative imports without `.js`, a few
  implicit `any`). It is its own change, made after this phase merges, on its own branch.
- **Phase 04 reads `cells`' iid** to build the answer graph; the Cytoscape webview and its build are already in place from here.
