---
kind: adr
status: accepted
date: 2026-12-04
decision-owners: [Founder, TypeDBLite maintainers]
extends: [adr-015, adr-017]
---

# ADR-018: The doc-graph explorer is its own panel over the data store, and the graph operations are paged

- **Status:** Accepted on 2026-12-04. D1 to D5 are the founder's answers to the feature's open questions 1 to 5, given the same day;
  D6 follows from D2. The founder accepted the ADR as written.
- **Date:** 2026-12-04
- **Decision owners:** Founder; TypeDBLite maintainers
- **Extends:** [ADR-015](adr-015-the-document-and-graph-stores-live-in-this-repository.md) (the stores and their operations; this
  pages two of them) and [ADR-017](adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md) (the webview
  pattern and the graph library; this reuses both).
- **Feature:** [doc-graph-explorer](../planning/doc-graph/doc-graph-explorer/doc-graph-explorer.feature.md), in the
  [doc-graph initiative](../planning/doc-graph/doc-graph.initiative.md).

---

## Context

The graph explorer (ADR-017) shows what a TypeDBLite database holds, through the engine host. The doc-graph explorer shows what a
**data store** holds, through the data store's sidecar: documents as nodes, their links as edges. The two read different things from
different processes. Phase 00 re-checked the data store on `main` and measured the cost of reading a graph
([measurements](../planning/doc-graph/doc-graph-explorer/phases/00-scope-and-adr/measurements/list-cost.mjs), 2026-12-04, the bundled
binary over one sidecar):

| Graph | `graph.node.list` | `graph.edge.list` | Answer size |
| ----- | ----------------- | ----------------- | ----------- |
| 1,000 nodes, 1,329 edges | 59 ms | 183 ms | 313 KiB |
| 5,000 nodes, 6,662 edges | 284 ms | 752 ms | 1.6 MiB |

The cost is linear in the graph, so a 100,000-node graph is about 20 s and 32 MB (extrapolated, not measured). `graph.node.list` and
`graph.edge.list` answer the **whole** array with no limit, while `document.list` and `graph.list` are already paged
(`limit`, `offset`, `total`). A node does not carry its document's `path`.

## Decisions

**D1. A separate Doc-Graph panel.** It has its own webview script and reuses the graph explorer's patterns (panel HTML, the message
protocol asserted by the e2e, `focus` computed in the extension, Cytoscape) and none of `ExplorerSession`, which is specific to the
engine host. Cost: a third Cytoscape copy (about 455 KB) in the `.vsix`, which ADR-017's own two-script decision already accepted.

**D2. `graph.node.list` and `graph.edge.list` are paged** in the data store, with `limit`, `offset` and `total`, as `document.list`
does. The view's node cap then costs what it draws, and an agent over MCP gets the same bound. This changes the stores' public
surface, so it ships with an acceptance feature in `libs/acceptance` and an entry in the data store's README (the feature's invariant
8). The default page size and whether an unpaged call stays valid (it must, for existing callers) are settled in Phase 01.

**D3. Filters run in the extension, over the facets each node carries.** The explorer defines no facet names: it offers the ones
present. Content is searched by `document.search`, and both use the same facet vocabulary.

**D4. A node's file path is fetched on click.** The graph holds nothing the document store does not: opening a node costs one
`document.get`. No `path` facet is added to the node.

**D5. The store is the first workspace folder with a project marker.** A status-bar item names it and a command chooses another
directory. A directory with no marker says so and offers *Create project*, as the ingest does.

**D6. Which nodes are drawn when the cap bites** is decided in Phase 04, when the 5,000-node case is built. D2 gives nodes in id
order, so *the first N by id* is the baseline. Edges are paged by edge id, not by endpoint, so drawing only the edges between drawn
nodes may need an input the edge list does not have yet (a node-id filter). Phase 01 records what it finds.

## Consequences

- A stores-surface change (D2) lands in a feature that is otherwise read-only. The explorer itself still calls queries only.
- Three Cytoscape copies ship in the extension until the webviews share a bundle; that is a packaging follow-up, not a blocker.
- Opening a file costs a round trip (D4), which is fine for a click and wrong for a bulk action. A bulk action would need a decision of
  its own.
- This ADR does not decide the release: question 7 is deferred, so the version this ships in is chosen when it is cut.

## Amendments

**2026-12-04, Phase 01 (D2 and D6).** D2 is built: `graph.node.list` and `graph.edge.list` take `limit` and `offset` and answer
`{ nodes|edges, total, limit, offset }`; **with neither input they answer the whole array as before**, so the shape follows whether a page
was asked for and no existing caller changed. Measured at 5,000 nodes
([page-cost.mjs](../planning/doc-graph/doc-graph-explorer/phases/01-open-a-store/measurements/page-cost.mjs)): a page of 500 is 81 KiB
against 809 KiB for the whole list, but **it takes the same time (261 ms against 292 ms)**, because the store still reads the whole graph
to answer. So D2 bounds what crosses to the caller and what the editor holds, not the store's work; pushing the page into the engine's
query is a follow-up, not done. For D6, the extension reads the first N nodes by id and then **scans every edge page**, keeping the edges
between the nodes it read: that is linear in the graph's edges whatever the cap, and a node-id filter on `graph.edge.list` would remove it.
Phase 04 measures it at scale and decides.


**2026-12-04, Phase 04 (D6).** Decided on [read-cost.mjs](../planning/doc-graph/doc-graph-explorer/phases/04-other-graphs-and-scale/measurements/read-cost.mjs):
the first N nodes by id, then **every edge in one request** (pages of 10,000), keeping the edges between the nodes read. Pages of 500 cost
11.5 s at 5,000 nodes because each request reads the whole graph; one page costs 0.8 s. No node-id filter on `graph.edge.list`. The
panel lays out with `cose` to 500 nodes and `breadthfirst` above, because `cose` takes 5.8 s at 1,000 nodes (`layout-cost.mjs`). The
node limit setting's maximum is 5,000.
