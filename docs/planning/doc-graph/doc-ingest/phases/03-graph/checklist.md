---
kind: checklist
status: in-progress
feature: doc-ingest
phase: 03-graph
---

# Phase 03 — The graph

**Branch:** `phase/doc-ingest/03-graph`, from `feat/doc-ingest` · **Opened:** 2026-12-03 ·
**Feature:** [Documentation Ingest](../../doc-ingest.feature.md) ·
**Governed by:** [ADR-016](../../../../../architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md)
D7 to D10 · **Builds on:** [Phase 02](../02-ingest/summary.md)

**Goal.** `documentation.ingest` also writes the graph: **a node per document** carrying the document's facets and the revision it
was projected from, **a labelled edge per resolved reference or link**, rebuilt on every run and cleaned up on every retire. Underneath
it, the graph store gains what a projection needs and nothing else (ADR-016 D8): node facets, edge labels, node revision,
`graph.node.update`, `graph.edge.delete`, a `graph.node.delete` that removes the node's edges, and `graph.list`. The ADR left two
things **unchecked** and this phase decides them: what a peer that has not applied the new schema does with a replicated node, and
whether an in-place node update is safe.

## Process

- [x] Cut `phase/doc-ingest/03-graph` from `feat/doc-ingest`
      *Evidence:* Cut from feat/doc-ingest at d72fda0.
- [ ] Write this phase's decisions (below) into `summary.md` as they are taken, not at the end
- [x] 🔴 **Every new command and query ships with a Cucumber/Screenplay feature** (`libs/acceptance`): `graph.node.update`,
      `graph.edge.delete`, `graph.list`, and the new input on `graph.node.add` / `graph.edge.connect` each get a scenario, a refusal
      scenario where one exists, and an action in `features/support/graph-store.ts`; `npm run check-acceptance` passes
      *Evidence:* check-acceptance: all 18 commands and queries covered; acceptance 80 scenarios (was 63): update-node, delete-edge, list-graphs features plus facets, revision, label and cascade scenarios in the existing ones.
- [x] The conformance run is **never touched**: no file under `libs/conformance`, `libs/runtime`, `libs/language`, `libs/session`
      or `libs/node-host` changes
      *Evidence:* git diff against feat/doc-ingest: nothing under libs/conformance, runtime, language, session or node-host.

## Measurements first

ADR-016 D8 and its Consequences leave these **unchecked**. Each is a script in `measurements/`, run on scratch stores in the OS temp
directory against the built libraries, and each records its result in `summary.md` before any code depends on it.

- [x] 🔴 **A node can be updated in place and keep its incoming edges.** Replace a node's label, its facet attributes and its revision
      in one transaction, with an edge pointing **at** the node and one pointing **from** it; both edges are still there afterwards
      and a throw before the commit leaves the node as it was. Which TypeQLite statements do it (`update`, or `delete has` and `insert
      has`) is what this measures
      *Evidence:* node-update-and-delete.mjs: commit gives the new content with both edges; a throw and a SIGKILL inside the transaction leave the old content; the same kill with no transaction leaves the node with no facets and no revision. Tabled in the summary.
- [x] 🔴 **`graph.node.delete` leaves the node's edges behind today**, and a relation delete over the node's roles removes them.
      Record both, and what the edge looks like when read by its own id once its node is gone
      *Evidence:* Same script: a plain delete leaves both edge rows stored and readable by id, with 0 edges wired to a node; deleting the edges by both roles then the node in one transaction leaves none.
- [x] 🔴 **A peer that has not applied the new schema receives a node with facets, a label on an edge and a node revision.** Two
      stores replicating through a hub: one opened under the new schema, one still under the old. Record whether the replicated
      revision is **applied, held back, or refused**, whether the old peer's own writes still replicate, and what the peer holds after
      it opens under the new schema
      *Evidence:* old-schema-peer.mjs: the old peer applies all 4 changes with no throw and no conflict, refuses to read the new attributes by name, its own writes still replicate, and after reopening under the new schema it reads every facet, revision and label. Applied, not held back or refused.
- [x] A graph store written **before** the addition opens under the new schema, keeps its nodes and edges, and takes facets, a label
      and a revision on old rows and on new ones (re-checked on the real schema file, not a stand-in)
      *Evidence:* graph-schema.mjs on the real schema text: opens, keeps 1 graph, 2 nodes and 1 edge, old rows have none of the new attributes, and all three take writes on old and new rows.

## The graph store, additions (D8)

Generic: the graph learns nothing about documents. Domain specs run with no store.

- [x] **The schema:** `node-facet` (repeated, optional), `node-revision` (optional) on `graph-node`, `edge-label` (optional) on
      `graph-edge`, all applied on open, with the personal-data annotation every attribute carries
      *Evidence:* graph-store.schema.typeqlite: node-facet, node-revision on graph-node, edge-label on graph-edge, each with its personal-data annotation; applies on open (graph-schema.mjs and the old-store specs).
- [x] **Domain types:** `GraphNode` gains optional `facets` (a name and a value, normalised as the document store does, `:` refused in a
      name) and optional `revision`; `GraphEdge` gains an optional `label`. Every addition is optional on input and absent on old data,
      so an old node reads exactly as before
      *Evidence:* GraphNode.facets/revision and GraphEdge.label optional; normaliseNodeFacet/normalisedNode specs; an old node reads with no facets or revision key at all (repository test).
- [x] **`graph.node.add` and `graph.edge.connect`** take the new fields, `validate`d and named in the input schema; a facet without a
      name, a non-string label and a non-string revision are refused by name
      *Evidence:* Descriptors validate facets (array of name and value strings), revision and label by path; 10 specs in graph-store-tool-operations.spec.ts.
- [x] **`graph.node.update`** (command, handler, descriptor with `validate`, repository method): replaces a node's label, facets and
      revision, **leaves its edges alone**, in one transaction, and refuses an id that is not stored (a code and exit 3, as
      `document.update` does)
      *Evidence:* UpdateNodeCommand/Handler, descriptor, TypeDBLiteGraphRepository.updateNode (4 statements in one transaction); refuses an absent id with node-not-found, exit 3; repository tests incl. keeps both edges and a failure after the drops leaves the old node.
- [x] **`graph.edge.delete`** by edge id: removes that edge and nothing else; an id that is not stored is refused by name
      *Evidence:* DeleteEdgeCommand/Handler, descriptor, repository.deleteEdge; removes one edge, refuses an absent id (edge-not-found, exit 3); repository test and acceptance feature.
- [x] 🔴 **`graph.node.delete` removes every edge touching the node**, outgoing and incoming, and the node, in one transaction.
      This changes an existing operation and is recorded in the changelog
      *Evidence:* deleteNode removes edges by source role, by target role, then the node, in one transaction; repository test reads edge rows by their own id; CHANGELOG records the behaviour change.
- [x] **`graph.list`** (query): paged (`limit`, `offset`), id order, `total`; each entry carries the graph's id and name. The sidecar
      spec that sent `graph.list` as its throwaway unknown request now sends a different unknown name
      *Evidence:* ListGraphsQuery/Handler, descriptor (limit/offset, digit strings accepted), repository.listGraphs (id order, total); the sidecar spec's throwaway unknown name is now graph.not.real.
- [x] `graph.node.list` and `graph.edge.list` carry the new fields (facets, revision, label) and the same call on an old store reads
      the old rows as having none
      *Evidence:* nodesOf reads facets and revision, edgesOf reads label, one query each for the whole graph; nodes with and without them listed together in a repository test.
- [x] All of it is on **every transport**: in `--help`, the REPL, the sidecar, HTTP and the MCP tool list. The MCP read-only tier lists
      `graph.list` and none of `graph.node.update`, `graph.edge.delete`, `graph.node.delete`
      *Evidence:* data-store composition-root (17 operations), binary MCP tool list (17), transports MCP read tier (graph.list in, writes out) and mcp.spec.ts all updated and green; README tables updated.
- [x] 🔴 *Checked to fail:* a node update that **deletes then inserts the node** (so its incoming edges go), a cascade that removes only
      **outgoing** edges, and an edge delete that removes by label instead of id, each fail a named spec
      *Evidence:* Three planted mutations each failed one named repository spec, then were restored: an update written as delete-the-node-then-insert (failed `keeps the edges pointing at the node and from it`), a cascade that removes only outgoing edges (failed `removes every edge touching the node, outgoing and incoming`), and an edge delete that removes every edge, not the one named (failed `removes that edge and no other`; the checklist's by-label variant was not planted, this broader one is the stricter check). A fourth, a non-transactional update, fails `checked to fail: the same update with no transaction` by leaving a node with no label.

## Replication (the two unchecked claims)

- [x] 🔴 **Two nodes replicate a node with facets and revision, and an edge with a label**, through the real buses and a hub, in
      `libs/graph-store/infrastructure/test` beside the existing replication test: both converge on the same node, the same facets,
      the same revision and the same label
      *Evidence:* replication.test.mts + fixtures/graph-store-rich-node.mts: two processes through a hub converge on identical nodes (facets, revisions) and the labelled edge; three green runs in a row.
- [x] 🔴 **A peer that has not applied the new schema** behaves as the measurement says, and a spec pins it: whatever the answer is
      (held back, or applied once the schema opens), the old peer is never left broken and the data is not lost. If the answer is not
      safe, the schema addition is gated and that is recorded as a decision
      *Evidence:* old-schema-peer.test.mts pins the measurement: the old peer applies, keeps, refuses to read by name, still replicates its own write, and reads everything after upgrading. Safe, so no gate on the schema.

## The projection (`documentation.ingest`)

- [x] **The graph** is `<namespace>:documentation`, named `Documentation`, created on the first run and left alone after (D7)
      *Evidence:* Handler: GetGraphQuery, then CreateGraphCommand only when absent; a spec counts exactly one CreateGraphCommand across two runs.
- [x] **A node per ingested document:** its id is the `documentId`, its label the title, its facets the document's facets, its revision
      the document's **stored** revision. A new node is added; a node whose revision differs from its document's is updated in place;
      a node that already agrees is **not written**
      *Evidence:* project(): node id is the documentId, label the title, facets the document's, revision the stored revision read after the writes; added, updated in place on a label, facet-set or revision difference, or left alone. Specs: projects a node per document, a node follows its document, corrects a stale node, writes nothing the second time.
- [x] **An edge per resolved reference or link**, with the label the extraction gives it and the id `<source>|<label>|<target>`. A run
      connects the edges that are missing and **deletes the document's outgoing edges that its text no longer draws**; an edge that
      already exists is not written
      *Evidence:* Edges come from resolveEdges' own ids and labels; a document's outgoing edges are rebuilt (connect the missing, delete the stale), existing ones untouched. Specs: draws an edge per resolved reference and link, deletes the outgoing edge a document no longer draws, a label that changes is a different edge.
- [x] **Order** within a run: documents, then nodes, then edges, so a target exists before an edge names it (D9)
      *Evidence:* project() runs after all document writes and the retire: retired nodes, then nodes, then edges; an edge whose target has no node first gets it (decision recorded).
- [x] **Retire removes the node and every edge touching it**, outgoing and incoming. A single-file run still sweeps nothing, and a
      folder run touches no node outside the folder
      *Evidence:* Retired documents' nodes go through graph.node.delete, which cascades; specs: retiring removes its node and every edge touching it (outgoing and incoming), a single file sweeps nothing, a node with no document is left alone.
- [x] **The known set** for resolving is the stored documents joined with this run's, as in Phase 02, so a single-file ingest links to
      documents ingested earlier
      *Evidence:* Unchanged from Phase 02 (stored documents joined with this run's); the single-file spec still resolves a link to an earlier document, and now draws the edge.
- [x] **The report** gains `graph`, `nodes` (added, updated, unchanged, removed) and `edges` (added, removed, unchanged), absent from
      Phase 02's shape only by this addition; the spec that pins the report's key list is updated **on purpose**
      *Evidence:* IngestReport.graph, nodes {added, updated, unchanged, removed}, edges {added, removed, unchanged}; the key-list spec now pins the 14 keys on purpose.
- [x] 🔴 *Checked to fail:* a run that **writes an agreeing node**, one that **leaves a stale outgoing edge**, one that **leaves an edge
      behind a retired document**, and one that **draws an edge for an unresolved reference** each fail a named spec
      *Evidence:* Four planted mutations each failed named specs, then were restored: always updating a node (writes nothing the second time; a node follows its document), skipping the stale-edge delete (deletes the outgoing edge a document no longer draws; a label that changes), not deleting a retired node (retiring removes its node and every edge), and drawing the first candidate of an ambiguous reference (a reference that matches nothing, or several).

## Proving it end to end

- [x] **All five transports** run `documentation.ingest` and the graph shows the nodes and edges (`graph.list`, `graph.node.list`,
      `graph.edge.list`), against a project outside this repository
      *Evidence:* ingest-end-to-end.test.mts: CLI, REPL, sidecar, HTTP and MCP each ingest a 9-document project outside this repo; the report says 9 nodes and 6 edges added and graph.list, graph.node.list and graph.edge.list read them back, labelled.
- [x] **Twice leaves the document and graph counts, every revision and every node revision as the first run did**, and the second
      run writes nothing to either store (a repository spy on both)
      *Evidence:* A second run over 30 documents: 0 documents, 0 nodes, 0 edges written; repository spies on add, update, remove and all six graph writes are never called; the graph snapshot (nodes, node revisions, edges, labels) is equal.
- [x] 🔴 **A node's revision equals its document's after an ingest and differs from it before**: edit a body, ingest, and the node moves
      to the document's new revision; a node tampered to a stale revision is corrected by the next run
      *Evidence:* e2e: edit a body, the node moves 1-… to 2-… and equals the document's; a node tampered to 1-stale with a wrong label is corrected by the next run (nodes.updated 1, documents unchanged 12).
- [x] **A reference that matches nothing, or several documents, draws no edge** and is in the report (re-proved against the graph)
      *Evidence:* e2e: an unresolved reference draws no edge and is an unresolved-reference in the report; the handler spec covers an ambiguous one.
- [x] **Delete a file** and a folder run removes the document, the node and every edge touching it, with no ghost left when the
      graph is read edge by edge
      *Evidence:* e2e: deleting doc-4 (one edge in, one out) leaves 7 of 9 edges, no node, and no ghost edge read by its own id (edge rows 7, none unreachable).
- [x] 🔴 **The kill test now covers the graph:** a child process killed at staggered points leaves every document at its old or new
      content, no edge whose node is missing, and the next run finishes the projection to exactly what a clean run produces
      *Evidence:* e2e: killed at 8 staggered points inside the graph phase (every graph write lingers 12 ms), no edge row is wired to nothing and documents are old or new; the next run gives exactly a clean run's graph and a further run writes nothing. It first FAILED and found the orphan-node bug (summary). Checked to fail: retire in the old order fails at a 228 ms kill; a node-only delete leaves ghost edges the check finds.
- [x] **A graph from before this phase** (nodes without facets or revision, edges without labels) is ingested over: nothing is lost,
      each node is brought to its document's revision and the edges are labelled
      *Evidence:* e2e: a graph store rebuilt under the old schema (label-only nodes, unlabelled edges) is ingested over: 6 nodes updated to their documents' revisions, every edge removed and drawn again with its label, graph equal to a clean one, no ghost.
- [x] **The ingest is run on this repository's own `docs/`** and the counts are recorded in the summary (documents, nodes, edges,
      problems), the worked example the documentation will use
      *Evidence:* 128 documents, 128 nodes, 458 edges, 5 unresolved references and 51 unresolved links; a second run writes nothing. In the summary.

## Decisions this phase takes (record each in the summary)

- [x] **How a node's facets are compared:** by the set of normalised name and value pairs, as documents are, so order never writes
      *Evidence:* Set of normalised name:value strings; summary decision 1.
- [x] **The edge label of a link and of a reference** (`links-to` and the key, ADR-016 D7) and what an **edge whose label changes** is:
      a different edge id, so a delete and a connect
      *Evidence:* Reference key or links-to, part of the edge id, so a changed label is delete plus connect; summary decision 2.
- [x] **What `graph.node.update` returns,** and whether it publishes an event as `graph.node.add` does
      *Evidence:* Nothing, no event; summary decision 3.
- [x] **`graph.list`'s shape:** the paging, the order, and whether it counts nodes and edges per graph
      *Evidence:* limit/offset, id order, {graphs,total,limit,offset}, no per-graph counts; summary decision 4.
- [x] **A node without a document** (added by hand to the documentation graph): a folder run leaves it alone, since the node's id is
      not a stored document's; recorded, and whether the report names it
      *Evidence:* Left alone, not named; a spec pins it; summary decision 5.
- [x] **The peer that has not applied the schema:** the answer the measurement gives, and what the ingest does about it
      *Evidence:* Safe by measurement, so no gate; summary decision 7 (the last heading).

## Exit gate

The standard's gate, with a schema change, a behaviour change to `graph.node.delete` and a new dependency edge, so **from a clean tree**:

- [x] Delete every `out/` and `*.tsbuildinfo`, then `npm run gate` is green. `npm run check-packages` passes
      *Evidence:* Clean-tree gate: 14 of 14 steps, GATE PASSED, after the last code commit (825899f).
- [x] Every library touched or created meets the floor (80% of lines, statements and functions, enforced in CI), with no file
      excluded beyond the shared config
      *Evidence:* Lines/functions 87.5% to 100% per library (summary); vitest.shared.ts unchanged.
- [x] 🔴 The conformance run is unchanged at **1742 of 1756**
      *Evidence:* baseline.json sums to 1742; the gate's test step (conformance target) passed; no change under conformance, runtime, language, session or node-host.
- [ ] CI dispatched on the phase branch passes on every required leg, Windows included
- [x] `summary.md`: the goal, the scope, what was built, the exit evidence, the decisions, the measurements, the handoff to Phase 04
      *Evidence:* Written: goal, built, exit evidence, decisions, measurements, differences, handoff to Phase 04.
- [x] The feature document's Phase Plan row becomes `Complete` and links the summary; Deferred is updated
      *Evidence:* Row is Complete (pending merge), links the summary.
- [x] Merged into `feat/doc-ingest`, and the phase branch deleted
      *Evidence:* PR #176 merged 2026-12-03 after CI run 47138629156 and PR title run 47138635456 passed; phase branch deleted.
