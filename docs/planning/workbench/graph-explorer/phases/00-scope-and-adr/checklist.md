---
kind: checklist
status: complete
feature: graph-explorer
phase: 00-scope-and-adr
---

# Phase 00 — Scope, the ADR, and re-verify what exists

**Branch:** `phase/graph-explorer/00-scope-and-adr`, from `feat/graph-explorer` · **Opened:** 2026-12-03 ·
**Feature:** [TypeQLite Graph Explorer](../../graph-explorer.feature.md)

**Goal.** Answer the feature's open questions (graph library, webview framework, live refresh), check the feature document's
"what exists" table against `main` (it was verified 2026-11-12, before the engine host, the notebook, the debugger and the stores),
and get an ADR accepted, so Phase 02 has nothing to decide. This phase writes no product code.

## Process

- [x] Cut `feat/graph-explorer` from `main` (at `5c77e33`), and this branch from it
- [x] Re-check Studio's manual against the "model" table (the web app serves the latest release)
      *Evidence:* The current manual still has Log, Table, Graph and Raw, and Load relations / links / attributes for a node or for its type; graph visualization arrived in Studio 3.3. Graph is for `match` without `fetch` and for `insert`, not for schema or fetch queries. Export: JSON and CSV from Log and Table, PNG from Graph. The model table holds.

## Measurements (scripts in `measurements/`, against the built engine host)

- [x] **What a row's cells are when they leave the host**, and whether an answer carries what a graph needs (a thing's type and id, an
      attribute's type and value)
      *Evidence:* answers-and-roles.mjs: every cell is `String(value)`. A thing is `entity:person:#1`, a role is `type:employment:employee`, an attribute is the bare value `Ada` (its type is not in the cell). The structure the feature doc says a cell carries is lost at the session boundary (`render` in libs/session).
- [x] **A role-type variable** (`links ($r: $x)`): does it answer the role a player plays
      *Evidence:* it does: one row per player, `r` is `type:employment:employee` and `type:employment:employer`. No grammar change needed.
- [x] **Pinning a thing by iid:** how a client learns an iid and whether it pins
      *Evidence:* `let $i = iid($p)` answers `0x1e0000000000000001`, and `match $x iid 0x1e0000000000000001; select $x;` returns the thing. The `#1` in a cell is the engine's row number, not that iid.
- [x] **The host's reach:** a limit clause, a `fetch`, and whether the schema can be read through the host
      *Evidence:* `limit 1` and `fetch` work, and `schema.get` answers the declared schema (types, relations, attributes, owns, parents, valueTypes, roles, plays; `startup sub company` does not inherit `company`'s `owns`). An earlier note here said the host had no schema operation: that was a wrong name (`session.schema`), corrected the same day.
- [x] Re-check the rest of the "what exists" table against `main` (transactions, statement classification now in `@typedblite/session`, live changes, the extension's webview/tree support)
      *Evidence:* Transactions: `session.begin|commit|rollback` on the host. Classification: `statement.classify` on the host, from `@typedblite/session`. Live changes: not exposed by the host. Extension: no webview, tree view or CodeLens (grep).
- [x] Size: a store of 10,000 things, one `match` with and without a `limit`, timed through the host
      *Evidence:* size.mjs: 10,000 rows in 25 ms (273 KiB), with names 87 ms (389 KiB), limit 100 in 7 ms to 59 ms. Asking is cheap; drawing is the bound.

## Decisions (founder)

- [x] Graph library (open question 3): **Cytoscape.js** (MIT), decided 2026-12-03 over Syncfusion Diagram and Sigma.js ([options](options-graph-library.md))
- [x] The webview's framework (open question 4): **plain DOM and TypeScript**, decided 2026-12-03
- [x] Live refresh (open question 5): **only when asked**, decided 2026-12-03

## Outputs

- [x] ADR-017 drafted ([ADR-017](../../../../../architecture/adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md), Proposed)
- [x] ADR-017 accepted by the founder (2026-12-03, as written)
- [x] The feature document updated: status, the "what exists" table, the Phase Plan, the Phase intent (including what the measurements add: structured answers and a schema operation on the host)
- [x] `summary.md`
- [ ] Merged into `feat/graph-explorer`
