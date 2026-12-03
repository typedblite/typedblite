---
kind: summary
status: in-progress
feature: doc-ingest
phase: 03-graph
---

# Phase 03 — The graph: Summary

**Status:** in progress, written as the phase is built · **Branch:** `phase/doc-ingest/03-graph` ·
**Checklist:** [checklist.md](checklist.md)

This summary is completed at the phase's close. Until then it holds the measurements and the decisions the phase takes, written when
each is taken, so none is reconstructed from a diff.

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
