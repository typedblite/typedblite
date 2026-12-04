---
kind: summary
status: complete
feature: doc-graph-explorer
phase: 00-scope-and-adr
---

# Phase 00 — Summary

**Result.** The feature's seven open questions are answered, the "what exists" table is re-checked against `main`, and
[ADR-018](../../../../../architecture/adr-018-the-doc-graph-explorer-is-its-own-panel-over-the-data-store.md) is **accepted** (2026-12-04,
as written). No product code was written.

## Decisions (founder, 2026-12-04)

| # | Question | Decision |
| - | -------- | -------- |
| 1 | One panel or the graph explorer's | A separate Doc-Graph panel; patterns and Cytoscape reused, `ExplorerSession` not |
| 2 | How a large graph is bounded | **Page `graph.node.list` and `graph.edge.list` in the data store** (`limit`, `offset`, `total`) |
| 3 | Where filters run | In the extension, over the facets each node carries |
| 4 | A node's file path | Fetched on click with `document.get` |
| 5 | Which store | The first workspace folder with a marker; a status-bar item; a command to choose another |
| 6 | An ADR | A short ADR-018 for questions 1 to 5 |
| 7 | Release | **Decide later**; the release plan is left alone |

## What the measurements found

| Measurement | Result |
| ----------- | ------ |
| Reading a 1,000-node graph (1,329 edges) | `graph.node.list` 59 ms, `graph.edge.list` 183 ms, 313 KiB together |
| Reading a 5,000-node graph (6,662 edges) | `graph.node.list` 284 ms (809 KiB), `graph.edge.list` 752 ms (795 KiB) |
| Scaling | Linear: about 20 s and 32 MB at 100,000 nodes, **extrapolated, not measured** |
| Node ids | Unique across the whole store (`@unique` on `node-id`), so two graphs cannot share an id |

Asking for 5,000 nodes costs about a second, so the explorer would work today without paging. The decision to page is about the
graphs it is not tested on, and about an agent over MCP getting the same bound.

## What did not hold, or is still open

- **An earlier measurement was not kept.** A previous session recorded +0.4 s and 648 KB for 5,000 nodes and +1.4 s and 463 KB for
  4,999 edges, from a script that was not saved, on a graph of a different shape (no facets, a bare chain). The two sets of numbers
  are not comparable, and this phase's script, `measurements/list-cost.mjs`, is the one to rerun.
- **D6 of the ADR is open on purpose.** Edges are paged by edge id, not by endpoint, so drawing only the edges between the first N
  nodes may need a node-id filter on `graph.edge.list`. Phase 01 records what it finds.
- **The default page size** and keeping an unpaged call valid for existing callers are Phase 01's to settle.

## For Phase 01

- Page `graph.node.list` and `graph.edge.list` first: the data-store change, its acceptance feature in `libs/acceptance`
  (`tools/check-acceptance.mjs` enforces one), the README, and an entry for it in ADR-018's consequences.
- Then open a store: `DataStoreClient` over the first folder with a marker, the status-bar item, the choose-another command, the empty
  store's offer to ingest. The e2e asserts what was read, as the feature's definition of done says.
- The launch entry **Explore a graph store (harness)** disables the installed TypeQLite extension. A doc-graph harness would need the
  same.
