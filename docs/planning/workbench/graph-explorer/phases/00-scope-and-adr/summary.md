---
kind: summary
status: in-progress
feature: graph-explorer
phase: 00-scope-and-adr
---

# Phase 00 — Summary

**Result so far.** The feature's three open questions are answered, the "what exists" table is re-checked against `main`, and
[ADR-017](../../../../../architecture/adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md) is drafted.
**ADR-017 awaits the founder's acceptance**; this phase is not complete until then.

## Decisions (founder, 2026-12-03)

1. **Cytoscape.js** for the graph, over Syncfusion Diagram and Sigma.js. The deciding factor was the license (MIT against a
   proprietary, per-developer, key-registered library inside an MPL-2.0 project's published extension), not the features
   ([options](options-graph-library.md)).
2. **Plain DOM and TypeScript** in the webview, no framework.
3. **Live refresh only when asked.**

## What the measurements found

| Measurement | Result |
|---|---|
| A row's cells through the host | **Strings.** A thing is `entity:person:#1`, a role `type:employment:employee`, an attribute **only its value**. The `#n` is a row number, not the iid. Structure is lost in `libs/session`'s `render` |
| A role-type variable | Works: `links ($r: $x)` answers one row per player with the role. No grammar change |
| Pinning by iid | `let $i = iid($x)` answers an iid, and `match $x iid <it>` returns the thing |
| The schema through the host | `schema.get` answers the declared schema, no inherited edges. (An earlier note in the checklist said the host had no schema operation; that was a wrong name and is corrected there) |
| Size | 10,000 people: 25 ms and 273 KiB, with names 87 ms and 389 KiB, a limit of 100 in 7 to 59 ms. Asking is cheap; drawing is the bound |
| Studio's manual | The model holds (Log, Table, Graph, Raw; Load relations, links, attributes for a node or its type). Graph is for `match` without `fetch` and for `insert`, not schema or fetch queries |
| The extension | No webview, tree view or CodeLens yet |

## What this changes in the plan

- **Phase 02 starts with a host change:** a structured form of each answer cell beside `rows` (ADR-017 D4), in `libs/session` and
  `apps/engine-host`, not the runtime. The notebook's and debugger's tests staying unchanged is the proof it is additive.
- The schema graph needs no new host work (`schema.get`).
- Every phase ships its own e2e case (added to the feature doc on 2026-12-03).

## Left

- ADR-017 accepted by the founder, then merge this branch into `feat/graph-explorer`.
