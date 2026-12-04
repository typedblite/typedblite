---
kind: summary
status: in-progress
feature: doc-graph-explorer
phase: 01-open-a-store
---

# Phase 01 — Summary

**Result.** The data store pages `graph.node.list` and `graph.edge.list` (ADR-018 D2), and the extension opens a store: the first
workspace folder with a project marker, or a chosen directory, read through the sidecar into a bounded model, with the offer to ingest
an empty store and the offer to create a project. Nothing is drawn: the status bar says what was read.

## What was built

| Part | What |
| ---- | ---- |
| Data store | `graph.node.list` and `graph.edge.list` take `limit` and `offset` and answer `{ nodes\|edges, total, limit, offset }` in id order. **With neither, the whole array as before**, so the answer's shape follows whether a page was asked for |
| Acceptance | 7 scenarios in `list-nodes.feature` and `list-edges.feature`; acceptance 86 to 93 scenarios, all passing |
| Reading module | `apps/vscode/src/doc-graph/store.ts`: `readStore` over a reader that accepts only the four read operations, a node cap, edges kept only between nodes that were read, `firstProjectRoot`, `describeRead`. 15 specs, two mutations checked |
| Extension | `typedblite.docGraph.open`, `.chooseStore`, `.state` (hidden), the status-bar item, `typedblite.docGraph.nodeLimit` (500) |
| e2e | One case, run against the packaged `.vsix`: 40 passed, 0 failed (39 before) |

## What the measurements found

| Measurement | Result |
| ----------- | ------ |
| A page against the whole list, 5,000 nodes | whole list 292 ms and 809 KiB; page of 500 261 ms and 81 KiB; page of 50 256 ms and 8 KiB |

**A page cuts the bytes tenfold and the time not at all: the store still reads the whole graph to answer.** ADR-018 D2 said the cap
"costs what it draws"; that holds for what crosses to the extension and what it holds, not for the store's work. The README and the
ADR's amendment say so. Pushing the page into the engine's query is not done.

## What did not hold, or is still open

- **D6 is not settled.** The extension reads the first N nodes by id and scans every edge page, keeping the edges between the nodes it
  read, so reading is linear in the graph's edges whatever the cap. A node-id filter on `graph.edge.list` would remove the scan. Phase 04
  measures it at scale.
- **`data-store status` walks up.** A folder inside a project reports as a project with another `root`. The explorer uses the root the
  data store reports, not the folder it asked about.
- **The offer to ingest runs the existing command**, which ingests the *first workspace folder's* `docs/`. For a chosen directory outside
  the workspace the explorer says to run the ingest with the data store instead, and offers no button.
- **Not covered by a test:** the notifications themselves (their buttons) are not asserted by the e2e; the case asserts the state they
  follow. Create project's click path is not run.

## For Phase 02

- Draw `StoreRead` (`nodes`, `edges`, `undrawnNodes`, `undrawnEdges`) in a Doc-Graph panel of its own with Cytoscape, colour by the
  `kind` facet, label edges, and say the undrawn counts in the panel. The model is pure and already read through
  `typedblite.docGraph.state`.
- The status bar item and `typedblite.docGraph.open` refresh the store; the panel should open from the same command.
