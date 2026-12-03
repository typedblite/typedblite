---
kind: adr
status: proposed
date: 2026-12-03
decision-owners: [Founder, TypeDBLite maintainers]
extends: [adr-011]
---

# ADR-017: The graph explorer reads through the engine host and draws with Cytoscape.js

- **Status:** Proposed on 2026-12-03. D2 and D3 were decided by the founder the same day (Cytoscape.js with plain DOM; live refresh
  only when asked); D1 and D4 to D8 are for the founder to accept as written.
- **Date:** 2026-12-03
- **Decision owners:** Founder; TypeDBLite maintainers
- **Extends:** [ADR-011](adr-011-the-workbench-runs-typeqlite-in-a-separate-engine-host-process.md) (the workbench runs TypeQLite in a
  separate host process; this adds what the explorer needs from it and what it draws with).
- **Feature:** [graph-explorer](../planning/workbench/graph-explorer/graph-explorer.feature.md), in the
  [workbench initiative](../planning/workbench/workbench.initiative.md).

---

## Context

The explorer shows what a store *holds* as tables and graphs and lets a user expand a node. Phase 00 measured the engine host on
2026-12-03 ([measurements](../planning/workbench/graph-explorer/phases/00-scope-and-adr/measurements/)):

1. **Every answer cell leaves the host as a string** (`render` in `libs/session`): a thing is `entity:person:#1`, a role
   `type:employment:employee`, an attribute **only its value** (`Ada`). The `#1` is the engine's row number, not the iid. A graph
   needs a thing's type and iid and an attribute's `(type, value)` (ADR-006), none of which a string carries reliably.
2. **A role-type variable works** (`links ($r: $x)` answers one row per player with the role), and **`let $i = iid($x)` answers an iid
   that `match $x iid 0x…` pins**. No grammar change is needed.
3. **`schema.get` already answers the declared schema** (types, relations, attributes, `owns`, `parents`, `valueTypes`, `roles`,
   `plays`), with no inherited edges: it is the schema graph as data.
4. **Size is not the cost.** 10,000 people come back in 25 ms (273 KiB), with their names in 87 ms (389 KiB), through the host. What
   limits a graph is drawing it, not asking for it.
5. The extension has no webview, tree view or CodeLens yet.

## Decisions

**D1. The explorer reads through TypeQLite and only through it.** Every table, graph, expansion and detail view comes from
`session.run` or `schema.get` on the engine host. No SQL, no private read path. An expansion is a query the user could have typed,
and the Log view shows it. (The feature's invariant 1.)

**D2. The graph is drawn by Cytoscape.js (MIT), in a webview written in plain DOM and TypeScript, no UI framework.** It draws the
shapes natively, has neighbourhood and search as one-liners, takes the extension's theme, and needs no license, key or registration
from anyone who builds the `.vsix`. Syncfusion Diagram was considered and not chosen: it is proprietary and registered per
developer, and whether its community license covers redistribution in a `.vsix` is unconfirmed
([options](../planning/workbench/graph-explorer/phases/00-scope-and-adr/options-graph-library.md)). Decided by the founder.

**D3. The graph refreshes only when asked.** The change stream is not exposed by the host, and an explorer that re-runs a query on
demand is the same code path as the first run. Revisit after the explorer ships.

**D4. Answers keep their structure across the host, additively.** `session.run` gains a structured form of each cell (its kind, type,
iid and, for an attribute, its value) beside the existing `rows`, which stay exactly as they are, so the notebook, the debugger and
every other consumer are unchanged. The exact field is decided in Phase 02 against a spec; it is built in `libs/session` and
`apps/engine-host`, **not in the runtime**, so the conformance run stays at 1742 of 1756.

**D5. An expansion is an iid-pinned TypeQLite query, always with a limit.** It learns a node's iid from `let $i = iid($x)`, reads
the roles a thing plays with `links ($r: $x)`, and carries the bound (default 100). An expansion of "every node of this type"
reports how many nodes it did not draw. (The feature's invariant 4.)

**D6. The schema graph is `schema.get`, declared edges only.** The explorer adds no schema reader.

**D7. The explorer's data logic is pure functions in a library with no `vscode` and no DOM import**: answers to a graph model,
schema to a schema graph, a node to its expansion query. The webview and the extension are thin layers over it, and the webview is
driven by a message protocol, so it is proven through its messages and not its pixels.

**D8. Every phase ships its own e2e case** for what it delivers, in `nx run typeqlite-vscode:e2e` against the packaged `.vsix`, or
its checklist says why it cannot. Phase 07 adds only what needs the finished package.

## Consequences

- The host's answer grows (D4), and the notebook's and debugger's tests must stay green unchanged: that is the proof the change is
  additive.
- The `.vsix` gains Cytoscape.js and a webview bundle (Phase 07 measures the size; today it is 2.5 MB).
- A library chosen for MIT licensing and a size bound of about 100 nodes will need re-measuring if the bound is raised to tens of
  thousands; Cytoscape's WebGL mode or Sigma.js is where to look (the options document says so).
- Role labels, iid pinning and the schema graph need no engine change, so the feature has no conformance risk of its own.

## Not decided here

The webview's message protocol, the library's name and layout, the results panel's design (Phase 02 and later), and history, saved
queries and export (Phase 06).
