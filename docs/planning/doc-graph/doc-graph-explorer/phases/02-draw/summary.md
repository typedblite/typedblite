---
kind: summary
status: in-progress
feature: doc-graph-explorer
phase: 02-draw
---

# Phase 02 — Summary

**Result.** Opening a store now opens a Doc-Graph panel that draws the Documentation graph: a node for each document coloured by its
`kind`, an edge with its label for each link, a legend, and a notice for what the node limit left out. Pan, zoom and drag are
Cytoscape's. The model is a pure function; the panel reports what it drew, and the e2e asserts that report.

## What was built

| Part | What |
| ---- | ---- |
| Model | `src/doc-graph/model.ts`: `graphModel` turns a read into nodes, edges, a legend and notices. Colour is a kind's place among the graph's kinds in alphabetical order, so the first ten kinds get ten colours and the same graph is coloured the same each time. 9 specs |
| Protocol | `src/doc-graph/protocol.ts`: `graph` to the panel; `ready` and `drawn` back, the latter checked as untrusted. 3 specs |
| Page | `src/doc-graph/panel-html.ts`: one script by nonce, `default-src 'none'`. Titles and notices are set as text |
| Script | `src/doc-graph/webview/doc-graph.ts`: Cytoscape (a third copy, ADR-018 D1), `cose` layout without animation, reports nodes, edges, labelled edges and each kind's colour |
| Build | `esbuild.mjs` builds `out/doc-graph/doc-graph.js` (442.8 KB packaged); `project.json` credits it in the notices |
| e2e | One case: four documents of three kinds and none, three labelled edges, four distinct colours, and with a node limit of two, two drawn, one edge, and the notices. 41 passed |

## What did not hold, or is still open

- **No pixel check.** Nothing here looked at the panel on screen: the e2e asserts what the script reports it drew, as ADR-017 D7 decides.
  The layout (`cose`) is not measured at 500 nodes; Phase 04 measures the large case.
- **The kind is the facet named `kind`.** That is the one facet name the explorer reads, because the ingest writes it. A node without it is
  neutral, never dropped. If the ingest changes the name, `KIND_FACET` is the one line.
- **Colours are not tuned per theme.** The palette is mid-tone to read on both; node text is white, which a pale colour (`#edc948`) reads
  poorly on. A later phase can pick text by luminance.
- **The panel opens on every read**, including an empty store, where it shows the notice. A read that fails opens nothing.

## For Phase 03

- Filters over the facets each node carries, a search through `document.search` that highlights nodes, a document's detail with its
  neighbours, and opening the file behind a node. The panel needs the messages for them (`select`, `search`, `open`), with `focus`
  computed in the extension as the graph explorer does.
- `ModelNode.facets` already carries every facet, so a filter needs no read.
