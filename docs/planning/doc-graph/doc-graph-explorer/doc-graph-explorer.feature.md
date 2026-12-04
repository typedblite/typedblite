---
kind: feature
status: proposed
title: Doc-Graph Explorer
feature: doc-graph-explorer
branch: feat/doc-graph-explorer
initiative: doc-graph
depends-on: [doc-ingest, graph-explorer]
---

# Doc-Graph Explorer — Feature Doc

> **Status:** ✅ Complete, awaiting the founder's review of the pull request into `main` · **Written:** 2026-12-04 · **Branch:** `feat/doc-graph-explorer`, from `main`
> (cut 2026-12-04 at `2e76007`) · **Depends on:** [doc-ingest](../doc-ingest/doc-ingest.feature.md) (complete, on `main`) and the
> [graph explorer](../../workbench/graph-explorer/graph-explorer.feature.md) (complete, on `main`), whose webview and graph library
> this reuses · **Governed by:** [ADR-018](../../../architecture/adr-018-the-doc-graph-explorer-is-its-own-panel-over-the-data-store.md) (accepted)
>
> Request, 2026-12-02: *a Doc-Graph Explorer that runs against any data-store and defaults to the ingested documentation.*
>
> **A feature in the [Doc-Graph initiative](../doc-graph.initiative.md)**, the second of three. Its scope is the initiative's
> [doc-graph-explorer section](../doc-graph.initiative.md#doc-graph-explorer); this document turns that into phases and checks
> it against what is on `main` today.

## Process

Per the [Multi-Phase Lifecycle Standard](../../../standards/governance/multi-phase-lifecycle-standard.md).
`feat/doc-graph-explorer` is cut from `main`. Each phase branch, `phase/doc-graph-explorer/<NN>-<slug>`, is cut from it and merges
back into it. Each phase's checklist is written when that phase starts. The feature branch merges into `main` when the feature
completes.

## Motivation

[doc-ingest](../doc-ingest/doc-ingest.feature.md) turns a folder of Markdown into documents and a graph, and an agent can read them
through the data store's MCP server. **A person cannot.** There is no way in the editor to see what the documentation links to,
which decisions amend which, what depends on what, or to find a document by what it says and open the file. The Documentation graph
exists in the store and nothing draws it.

## What the explorer is

A VS Code view of **a data store**, not of a TypeDBLite database (that is the graph explorer's job):

1. **Opens a store.** The default is the workspace folder's own store, found through its project marker; a command chooses another
   project directory.
2. **Draws the documentation graph by default.** A document is a node coloured by its `kind`; an edge carries its relation label.
   Filters on the front-matter facets the nodes carry (`kind`, `status`, `tag`, `date`) mean the same in the graph and in a search.
3. **Searches the content** through `document.search` and shows which nodes match.
4. **Shows a document**: its facets, its neighbours, and a way to follow an edge.
5. **Opens the file behind a node.**
6. **Draws any other graph in the store**, assuming nothing about its labels.
7. **Offers to run the ingest** when the store has no documents. It never changes the store itself.

## What already exists: verified on disk 2026-12-04

This is load-bearing. Check it again before relying on it.

| Thing | State |
| ----- | ----- |
| Data-store operations | 17, on five transports: `document.add/get/remove/update/list/search`, `documentation.ingest`, `graph.create/get/list`, `graph.node.add/update/delete/list`, `graph.edge.connect/delete/list`. `document.list` and `graph.list` are **paged** (`limit`, `offset`, `total`). **`graph.node.list` and `graph.edge.list` return the whole array, with no limit** ([README](../../../../apps/data-store/README.md#operations)) |
| The Documentation graph | One graph per namespace, id `<namespace>:documentation`, name `Documentation`. A node's id is its `documentId`; it carries the document's facets and revision. An edge's id is `<from>\|<label>\|<to>` and carries a `label` ([`ingest-documentation.handler.ts`](../../../../libs/doc-ingest/application/src/lib/ingest-documentation.handler.ts)). **Verified live: 130 nodes and 463 edges for this repository's own `docs/`** (doc-ingest Phase 04 smoke) |
| A node's path | Documents have a `path` (project-relative, data the store keeps and never reads). **The node does not carry it**: the explorer reads it from `document.get` or `document.list` |
| Extension side | `DataStoreClient` (`apps/vscode/src/data-store`): one sidecar process per project root, lazy start, `call(root, operation, input)`. **Shaped for this feature**, built in doc-ingest Phase 04 |
| Webview side | The graph explorer's pattern: `panel-html.ts`, two webview scripts bundled with Cytoscape 3.35 (a copy each, on purpose), a message protocol asserted by the e2e, `focus` computed in the extension. **Cytoscape and a plain-DOM webview are decided** ([ADR-017](../../../architecture/adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md) D2, D3), and its `ExplorerSession` is engine-specific and not reusable |
| Packaging | The data store ships in the `.vsix` at `out/data-store/main.mjs`; `typedblite.dataStore.path` overrides it |
| e2e | `nx run typeqlite-vscode:e2e` installs the `.vsix` into a real VS Code (39 cases). The rule: every phase that ships something reachable ships its own case |

## 🔴 The invariants every phase is bound by

1. **Read-only.** The explorer calls queries only (`*.get`, `*.list`, `*.search`). It never calls a command; the ingest is its own
   command, which the explorer may offer and the user runs.
2. **The extension never defines the model.** Kinds, facets and the projection come from the library and the data store; the
   extension displays what they send. A kind it has not heard of is drawn with a neutral style, not dropped.
3. **A graph is bounded.** However large the store, the view draws at most a node cap and says how many it did not draw. A store
   with thousands of documents must not freeze the editor (the initiative's *Bounded* rule; the graph explorer's invariant 4).
4. **Nothing is read outside the project.** Opening a file from a node refuses a `path` that is absolute or climbs out of the
   project root, whatever the store says.
5. **The explorer changes nothing about the engine's or the stores' answers**, and the conformance run stays at **1742 of 1756**.
6. **Nothing private in this repository** (the standing rule): the downstream application is "a production application".
7. **Every phase ships its own e2e case** for what a user can reach, run against the packaged `.vsix`, or says why it cannot.
8. **Every new data-store operation or option ships a Cucumber/Screenplay feature** in `libs/acceptance` (`tools/check-acceptance.mjs`
   enforces it), and no change to the stores' public surface lands without an ADR line.

## Goals

1. **Open a store**: the workspace's own, or one the user chooses, and say plainly when there is none.
2. **The documentation graph**: documents as nodes coloured by kind, labelled edges, pan, zoom, drag.
3. **Filter** by `kind`, `status`, `tag` and `date`, in the graph.
4. **Search** the content and highlight the matching nodes.
5. **A document's detail**: facets, neighbours, and the file opened from it.
6. **Any graph in the store**, chosen from the store's `graph.list`.
7. **Bounded and empty states**: the node cap with the undrawn count, and the offer to ingest.

## Definition of done

"e2e" means `nx run typeqlite-vscode:e2e` against the packaged `.vsix`.

- [ ] 🔴 Every phase that ships something a user can reach ships its own e2e case in that phase (invariant 7).
- [ ] Opening a store reads the Documentation graph of a fixture project through the bundled data store. *e2e.*
- [ ] The graph model (nodes by kind, edges by label, the cap and the undrawn count) is a pure function with its own specs, including
      a kind the explorer has never seen.
- [ ] A filter on `status`, `kind`, `tag` and `date` keeps exactly the nodes whose facets match, and the same facet filters the
      search. *Specs, and e2e through the message protocol.*
- [ ] A search through `document.search` highlights the matching nodes. *e2e.*
- [ ] Opening a node opens the file behind it, and a `path` that climbs out of the root is refused. *Spec for the refusal; e2e for the open.*
- [ ] Another graph in the store is drawn with nothing assumed about its labels. *e2e.*
- [ ] A store of 5,000 nodes opens within the cap, reports the undrawn count, and the editor stays responsive. *Measured, in the phase summary.*
- [ ] An empty store shows the offer to ingest, and the explorer wrote nothing. *e2e.*
- [ ] 🔴 The conformance run is unchanged at **1742 of 1756**.
- [ ] The extension README, `AGENTS.md` and the project overview memory name the explorer. (The guide itself is doc-graph-docs.)
- [ ] Build, typecheck and test are green for everything touched, from a clean tree.

## Out of scope

- **Editing documents or writing back to files** through the explorer (initiative).
- **Running the ingest from inside the view.** The explorer offers it; the existing command runs it.
- **Live refresh.** The view refreshes when asked, as the graph explorer's does (ADR-017 D5). Revisit with it.
- **A TypeDBLite database's graph.** That is the [graph explorer](../../workbench/graph-explorer/graph-explorer.feature.md).
- **Natural-language questions** over the documents; the MCP server already serves an agent.
- **The guide, the website and the news item.** That is [doc-graph-docs](../doc-graph.initiative.md#doc-graph-docs), one slice per merged phase.

## Open questions for Phase 00

**Answered 2026-12-04** (the founder took every recommendation below except question 7, which is decided later; see the
[Phase 00 summary](phases/00-scope-and-adr/summary.md) and ADR-018). Each had my recommendation.

1. **One panel or the graph explorer's?** *Recommend a separate Doc-Graph panel with its own webview script,* reusing the patterns
   (panel HTML, message protocol, Cytoscape) and none of `ExplorerSession`. The two read different things through different hosts,
   and a shared panel would carry both models. Cost: a third copy of Cytoscape in the `.vsix` (about 455 KB), which the graph
   explorer's own two-script decision already accepted.
2. **How is a large graph bounded?** `graph.node.list` and `graph.edge.list` return everything. Options: (a) page them in the data
   store (`limit`, `offset`, `total`, as `document.list` does), *recommended*: the cap then costs what it draws, and an agent over
   MCP benefits too; it is a change to the stores' public surface, so it needs an acceptance feature and an ADR line (invariant 8);
   (b) fetch all and cap in the extension: no data-store change, but it moves every node of a 100,000-node graph over the sidecar
   to draw 500. Which nodes are drawn when the cap bites (by degree, by kind, first by id) is a second decision inside (a).
3. **Where do filters run?** *Recommend in the extension, over the facets each node carries* (D1 put them there so a graph filter
   needs no join), and `document.search` for content. The explorer defines no facet names: it offers the ones present.
4. **The node's path.** The node does not carry its document's `path`, so opening a file costs a `document.get`. *Recommend leaving
   it so* (the graph holds nothing the document store does not): fetch on click. Alternative: a `path` facet on the node (a doc-ingest
   change, and it duplicates a field that changes when a file moves).
5. **Which store, with several workspace folders.** *Recommend:* the first folder with a project marker, a status-bar item naming it,
   and a command to choose another directory. Opening a directory with no marker says so and offers *Create project*, as the ingest does.
6. **An ADR or not.** The explorer adds a surface and probably a data-store option (question 2). *Recommend a short ADR-018* recording
   questions 1 to 5, so the next reader finds the reasoning in one place.
7. **Release.** *Recommend* naming this in the release plan and `docs/development/releasing.md` as the minor release before 1.0.0
   (initiative D4), version chosen when it is cut.

## How this gets proven

**The data is proven without a screen.** The graph model, the filter and the cap are pure functions with specs over fixture
stores and a frozen corpus, including a kind the explorer has never seen and a graph with no facets at all.

**The store side is proven through the real binary**, as doc-ingest's was: the bundled data store over a sidecar, from another
working directory, against a project the test creates.

**The webview is proven through its messages**, as the graph explorer's is: the e2e opens the panel, posts the protocol's messages
and asserts the model it reports. No pixel tests.

## Phase Plan

| # | Phase | Status | Summary |
| - | ----- | ------ | ------- |
| 00 | Scope, the open questions answered, ADR-018, this table re-verified | Done, awaiting merge | [summary](phases/00-scope-and-adr/summary.md) |
| 01 | Open a store: the workspace's or a chosen one, the Documentation graph read through the sidecar, the empty-store offer | Done, merged (#191) | [summary](phases/01-open-a-store/summary.md) |
| 02 | The documentation graph: render, pan, zoom, colour by kind, labelled edges, the node cap | Done, merged (#192) | [summary](phases/02-draw/summary.md) |
| 03 | Filter, search, a document's detail, open the file | Done, merged (#193) | [summary](phases/03-filter-search-open/summary.md) |
| 04 | Any graph in the store; the size bound at scale | Done, merged (#194) | [summary](phases/04-other-graphs-and-scale/summary.md) |
| 05 | Packaging, the e2e cases that need the finished package, README and `AGENTS.md` | Done, merged (#195) | [summary](phases/05-package-and-docs/summary.md) |

## Phase Intent

A forward plan. Each phase's checklist is written when that phase starts, and phase 00 may move work between these.

**00 — Scope.** Take the seven questions. Write ADR-018. Re-check the "what exists" table and measure the cost of
`graph.node.list` on a generated 5,000-node graph, so question 2 is decided on a number. *Done: 284 ms and 809 KiB for the nodes,
752 ms and 795 KiB for the edges; the founder chose to page both lists.*

**01 — Open a store.** First, **page `graph.node.list` and `graph.edge.list`** in the data store (ADR-018 D2), with its acceptance feature
and README. Then a command and a status-bar item; `DataStoreClient` reads `graph.list` and the Documentation graph's nodes and
edges (paged if question 2 says so); the empty-store offer. No drawing yet: the e2e asserts what was read.

**02 — The documentation graph.** The pure graph model; a webview script with Cytoscape; kinds coloured, edges labelled, the cap and
the undrawn count shown.

**03 — Filter, search, detail, open.** Facet filters; `document.search` highlights; a detail view with neighbours; open the file
(invariant 4's refusal included).

**04 — Any graph.** A picker over `graph.list`; neutral styling for unknown labels; the 5,000-node measurement in the summary.

**05 — Packaging.** The webview script in the `.vsix`, cases that need the finished package, README, `AGENTS.md`, notices.

## Deferred

Anything a phase defers is recorded here, not only in a commit message.

- **The release** (open question 7): which minor release before 1.0.0 carries this, and its line in the release plan and
  `docs/development/releasing.md`. Decided later by the founder (Phase 00, 2026-12-04).

## Key Documents

- [Doc-Graph initiative](../doc-graph.initiative.md): the model, the decisions D1 to D6, the invariants
- [Documentation Ingest](../doc-ingest/doc-ingest.feature.md) and
  [ADR-016](../../../architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md): what fills the stores
- [Graph Explorer](../../workbench/graph-explorer/graph-explorer.feature.md) and
  [ADR-017](../../../architecture/adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md): the webview
  pattern and the graph library
- [ADR-015](../../../architecture/adr-015-the-document-and-graph-stores-live-in-this-repository.md): where the stores live
- [`apps/data-store/README.md`](../../../../apps/data-store/README.md): the operations
