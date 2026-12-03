---
kind: summary
status: complete
feature: doc-ingest
phase: 03-graph
---

# Phase 03 — The graph: Summary

**Closed:** 2026-12-03 (build, local gate and CI; the merge into `feat/doc-ingest` follows) ·
**Branch:** `phase/doc-ingest/03-graph` · **Checklist:** [checklist.md](checklist.md)

## Goal

`documentation.ingest` also writes the graph: a node per document carrying its facets and the revision it was drawn from, a labelled
edge per resolved reference or link, rebuilt on every run and cleaned up on every retire. Underneath it, the graph store gains what a
projection needs (ADR-016 D8), and the two things the ADR left unchecked are decided by measurement.

## What was built

- **Graph store:** `node-facet`, `node-revision` and `edge-label`, optional and absent on old data; `graph.node.update` (in place, one
  transaction, edges kept); `graph.edge.delete`; `graph.node.delete` now cascades (a recorded behaviour change); `graph.list`. 17
  operations on all five transports.
- **Ingest:** the projection in `IngestDocumentationHandler`, the report's `graph`, `nodes` and `edges`, and `doc-ingest-application`
  depending on the graph store's application and domain.
- **Proof:** repository, handler, descriptor and replication specs; two-node replication of facets, revision and label; the
  old-schema peer pinned; 86 acceptance scenarios (was 63); an end-to-end test over five transports, an old graph store, and a kill
  test aimed into the graph phase.

## Measurements

ADR-016 D8 left four things unchecked. Each is a script in [measurements/](measurements/) (`schemas.mjs` derives the old and new graph
schema from the real schema file), run on scratch stores in the OS temp directory against the built libraries (`npm run build`
first); each exits 0 and changes nothing else.

**1. A node is updated in place and keeps its edges** ([node-update-and-delete.mjs](measurements/node-update-and-delete.mjs)). Node
`b` has an edge pointing at it (`a|links-to|b`) and one from it (`b|links-to|c`). The update is `delete has $f of $n` for its facets,
revision and label, then one `insert $n has …` with the new ones, with no node deleted.

| Case | Node `b` | Edges still stored and wired |
| ---- | -------- | ---------------------------- |
| Committed, in one transaction | `B2`, `owner:two` + `status:accepted`, `2-new` | both |
| An error thrown before the commit | `B`, `status:draft`, `1-old` | both |
| **SIGKILL in the middle of the transaction** | **`B`, `status:draft`, `1-old`** | both |
| *Control:* the same kill with **no** transaction | `B`, **no facets, no revision** | both |

So `graph.node.update` is the same four statements in one `TypeDBLiteDatabase.transaction`: an interrupted update leaves the node at
its old content and never half written, and the incoming edge is never touched (the edge belongs to the node entity, which is not
deleted). The control is the shape of the kill test's "checked to fail".

**2. `graph.node.delete` leaves the node's edges behind today** (same script). After the plain delete the node row is gone and
**both edge rows are still stored**, and the edge is still readable by its own id (`edge-id "a|links-to|b"` gives 1 row), but no
query that walks it to a node finds it (0 edges with both ends). A ghost, as ADR-016 says. Deleting the edges that have the node in
`source` and then in `target`, then the node, **in one transaction**, leaves 0 nodes and 0 edge rows: that is the cascade.

**3. A peer that has not applied the new schema applies the data and holds it unread** ([old-schema-peer.mjs](measurements/old-schema-peer.mjs)).
A new-schema peer writes two nodes with two facets each and a revision, and an edge with a label; the hub relays; a peer still on the
old schema pulls.

| Question | Answer |
| -------- | ------ |
| Does the old peer's pull throw? | **No**: 4 changes applied, 0 conflicts |
| Does it hold the nodes and the edge? | Yes (`a`, `b`, `a\|extends\|b`) |
| Can it read the facets, revisions and label? | **No, refused by name:** `Unknown attribute 'node-facet': type label 'node-facet' not found` (and the other two) |
| Do its own writes still replicate to the hub and on to the new peer? | Yes: the hub and the new peer both hold its node `c` |
| After it reopens under the new schema? | It reads **all of it**: both nodes' facets and revisions, and the label, with nothing lost and no second pull needed |

So the replicated attributes are **applied and kept, not held back or refused**; they are unreadable on that peer until it opens the
store under the new schema, and then they are there. An old peer is never broken and loses nothing. ADR-016's *Consequences* said
this was "not yet checked"; it is now, and the schema addition is safe to ship without a gate.

**4. A graph store from before this phase takes the new schema** ([graph-schema.mjs](measurements/graph-schema.mjs)). Written under the
old schema (1 graph, 2 nodes, 1 edge) and reopened under the real new one: it opens, keeps every row, the old nodes have no facet or
revision and the old edge no label, and a facet, a revision and a label can each be written on an old row and on a new one. A node
with no revision is found by `not { $n has node-revision $r; }`.

## Decisions taken

Each is inside ADR-016's bounds.

### How a node's facets are compared

**As a set of normalised `name:value` strings**, so order and repeats never make a node look changed and a second run writes nothing.
The repository normalises and de-duplicates on write and reads them back sorted; the projection compares the node it holds with the
node it would write by label, revision and that set. The label is compared as well as the revision: the revision already covers the
title, but a node tampered with by hand is healed, and a spec does that.

### The label of a reference and of a link, and an edge whose label changes

The label is the reference key (`extends`) or `links-to` (ADR-016 D7), and it is **part of the edge's id**
(`<source>|<label>|<target>`). An edge whose label changes is therefore a **different edge**: the run deletes the old one (it is an
outgoing edge the text no longer draws) and connects the new one, and the report says `removed: 1, added: 1`. There is no "relabel"
operation, because nothing needs one.

### What `graph.node.update` returns, and its event

**Nothing, and it publishes no event.** `graph.node.add` publishes `GraphNodeAddedEvent` to carry the engine's diagnostics, which
exist because an `insert` reports what it wrote. An update is four statements in a transaction and the node the caller sent is the
node that is now stored, so there is nothing to return. A node that is not stored is refused (`node-not-found`, exit 3), as
`document.update` refuses an absent id.

### `graph.list`'s shape

`limit` and `offset` (default limit 100, offset 0), **id order**, and the result `{ graphs, total, limit, offset }`, the same shape
and for the same reason as `document.list`. It does **not** count each graph's nodes and edges: that would be a query per graph on
every call for a number nothing in this feature uses, and `graph.node.list` and `graph.edge.list` answer it when it is wanted.

### A node with no document

**A folder run leaves it alone and the report does not name it.** The projection only touches the documents it read (and the nodes
of the ones it retired), so a node someone added by hand to the documentation graph survives, as a hand-added document does not (a
folder is the source of truth for the documents under it, D9, but there is no folder a node belongs to). A spec pins it. If a
node with no document ever needs reporting, it is an addition to the report, not a change to this rule.

### A document stored with no node, when an edge needs one

**The target gets its node, from the stored document.** A store ingested before this phase holds documents and no nodes, and a
single-file ingest of a document that references one of them would otherwise connect nothing (the engine's insert over an empty
match writes nothing, silently) and still count the edge. So before an edge names a target the graph lacks, the run adds that
target's node from what the document store holds (title, facets, revision) and counts it in `nodes.added`. An edge therefore never
names a node the graph does not have.

### The peer that has not applied the schema

**The measurement says it is safe, so the schema addition is not gated.** The old peer applies the replicated attributes, keeps them
unread until it opens the store under the new schema, and then reads all of it (measurement 3, pinned by
`old-schema-peer.test.mts`). The ingest does nothing about it, because there is nothing to protect.

### A node goes before its document does (found by the kill test)

The first version of the graph kill test **failed**: killed 49 ms into the graph phase, the next run left 3 more nodes than a clean run.
The retire removed a document and then its node, so a kill between the two left a node whose document was gone, and the next run
only retires what the document store still holds, so it never looked for it. **The order is now node first (with its edges, by the
cascade), then document.** A kill between the two leaves a document with no node, and the next run retires it again and finds
nothing to delete; every other step in a run is idempotent the same way, so any kill converges. The kill test is the proof: with the
two steps swapped back it fails at a 228 ms kill, and it passes with them in this order.

### An edge whose label is not the one its text gives it

**Deleted and drawn again.** An edge id has no label in it for a hand-connected edge to be wrong about, but its label can be missing
(an edge connected by hand, or by a build from before labels). There is no relabel, so the run counts it as one removed and one
added. A spec and the old-graph end-to-end case pin it.

## Exit evidence

- **The ingest on this repository's own `docs/`** (a copy, `data-store init`, `documentation.ingest --path docs`, the built binary):
  **128 documents, 128 nodes, 458 edges**, and 56 problems, none a failure: 5 `unresolved-reference` and 51 `unresolved-link`
  (all links to files that exist outside `docs/`, the Phase 02 figure), no malformed front matter and no unknown kind. By kind:
  adr 16, checklist 40, feature 7, initiative 2, memory 3, note 18, standard 2, summary 40. A second run: 128 documents, 128 nodes
  and 458 edges unchanged, nothing written. `graph.list` shows the one graph, `typedblite:documentation`.
- **Clean-tree `npm run gate`: green**, 14 of 14 steps, on Node 24.19.0 / Linux, after it deleted every `out/` and `*.tsbuildinfo`.
- **Coverage, lines / functions, against the 80% floor:** graph-store-domain 100 / 100, graph-store-application 100 / 100,
  graph-store-infrastructure 98.8 / 100, doc-ingest-domain 99.6 / 100, doc-ingest-application 95.6 / 98.0, doc-ingest-infrastructure
  94.9 / 87.5, data-store 91.0 / 94.9. No exclusion beyond the shared config.
- **Conformance unchanged at 1742 of 1756:** `baseline.json` sums to 1742, the conformance target passed in the gate, and nothing under
  `libs/conformance`, `libs/runtime`, `libs/language`, `libs/session` or `libs/node-host` differs from `feat/doc-ingest`.
- **Mutation-checked:** the graph store three ways (update as delete and insert, an outgoing-only cascade, an edge delete that removes
  more than the named edge), the projection four ways, and the retire order against the kill test.

## What differed from the plan

- **The kill test found a bug the plan did not expect** (the orphan node, above), and the fix changed the retire order from
  document-then-node to node-then-document.
- **A document with no node can need one** (a store ingested before this phase): the run adds the target's node before an edge names it.
- **An edge with the wrong or no label is drawn again**, which the checklist did not name.

## For Phase 04

- **The report is final in shape:** `scope`, `filesRead`, `added`, `updated`, `unchanged`, `byKind`, `retired`, `graph`, `nodes`,
  `edges`, `notIngested`, `unreadable`, `excluded`, `problems`. The extension shows it; `problems.links` is 51 benign lines on this
  repository, the noise decision Phase 02 handed to Phase 04.
- **The extension runs `documentation.ingest` over the data-store's sidecar** with a `path` relative to the project root; the
  palette command offers `docs/` and the Explorer entries use the clicked item (feature decision 5).
- **Graph read operations the explorer will use** are already there: `graph.list`, `graph.node.list` (with facets and revision) and
  `graph.edge.list` (with labels).

