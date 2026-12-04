---
kind: summary
status: complete
feature: doc-graph-explorer
phase: 04-other-graphs-and-scale
---

# Phase 04 — Summary

**Result.** The explorer reads any graph in the store. It opens Documentation when there is one, otherwise the first graph by id, and a
picker lists the others. Nodes with no `kind` and labels it has never seen are drawn as they come, in the neutral colour. D6 is decided on
measurements, and the measurements changed two things.

## Measured at 5,000 nodes and 6,662 edges

[read-cost.mjs](measurements/read-cost.mjs), through one warm sidecar:

| Read | Before (pages of 500) | After (pages of 5,000 nodes, 10,000 edges) |
| ---- | --------------------- | ------------------------------------------ |
| Cap 500: nodes, then every edge | 0.3 s + **11.5 s** | 0.3 s + 0.8 s |
| Cap 5,000: nodes, then every edge | 3.1 s + **11.3 s** | 0.35 s + 0.9 s |

Every request costs the whole graph (Phase 01's finding), so 14 edge pages cost 14 reads. One large page is one read. **D6 is decided:**
the first N nodes by id and a scan of the edges in one request, with no node-id filter on `graph.edge.list`: a filter would save the
transfer (0.8 MB), not the read, and only matters past 10,000 edges, where each further page adds about 0.85 s.

[layout-cost.mjs](measurements/layout-cost.mjs), Cytoscape headless with the panel's options:

| Layout | 500 | 1,000 | 2,000 | 5,000 |
| ------ | --- | ----- | ----- | ----- |
| `cose` | 1.5 s | 5.8 s | 25 s | about 7 minutes (default options) |
| `breadthfirst` | 0.08 s | | | 0.7 s |

`cose` is superlinear, so the panel uses it up to 500 nodes and `breadthfirst` above (`layoutFor`). The node limit setting now tops out at
5,000, which that layout draws in under a second.

## What was built

`store.ts`: `graphId` option, graph choice, page sizes. `model.ts`: `graphs`, `layoutFor`. Panel: a picker (shown from two graphs) and a
`choose` message, checked as untrusted. A hidden `chooseGraph` command for the e2e. The e2e adds a case with no Documentation graph, no
documents and two graphs.

## What did not hold, or is still open

- **No pixel check** of either layout; the numbers are headless Cytoscape, not a webview on screen. A browser is slower for painting 5,000 nodes, which this does not measure.
- **`breadthfirst` is readable for linked documents and not for a flat graph** (no edges): it lays them out in rows.
- Paging inside the engine (not reading the whole graph per request) remains the follow-up from Phase 01.
