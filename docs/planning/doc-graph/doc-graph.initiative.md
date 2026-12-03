---
kind: initiative
status: accepted
title: Doc-Graph
initiative: doc-graph
features: [doc-ingest, doc-graph-explorer, doc-graph-docs]
---

# Doc-Graph — Initiative

> **Status:** ✅ Accepted 2026-12-02, not started: the six decisions below are taken · **Written:** 2026-12-02 · **Branch:** none. An initiative has no
> branch; each feature is cut from `main`
> ([lifecycle standard](../../standards/governance/multi-phase-lifecycle-standard.md#branches)).
>
> Request, 2026-12-02: *a Doc-Graph Explorer that runs against any data-store and defaults to the ingested
> documentation; a documentation ingest into a data-store, as a command from the Command Palette and the
> Explorer context menu, for a folder and for a single Markdown document, modelled on how a production
> application ingests its documentation; and comprehensive documentation for both.*
>
> 🔴 **Read as one initiative, not three tasks** (the founder's framing). The ingest is the foundation:
> the explorer's default view is empty without it, and the documentation describes what both do.

This document holds what a feature document cannot: **what each feature is, the order, the shared decisions,
and what the founder decided.** Each feature gets its own feature document when it starts.

## The model (the founder's, 2026-12-02)

- The **document store** keeps each `.md` file's content, full-text searched (FTS5).
- The **graph store** is a **projection of the documents' links and references**. It holds nothing the documents
  do not say, and it can be rebuilt from them.
- **Both are indexed by the metadata in the document's front matter**: a document and its node answer to the
  same `kind`, `status`, `date`, `tags` and references, so a filter means the same in a search and in the graph.

```mermaid
flowchart LR
  md[".md file<br/>front matter + body"] -->|body| dstore["document store<br/>FTS over the content"]
  md -->|front matter| dstore
  md -->|links and references| gstore["graph store<br/>nodes and edges"]
  md -->|front matter| gstore
```

## What exists today (verified on disk 2026-12-02)

| Thing | State |
| ----- | ----- |
| `data-store` binary | Merged (#156-#164). Operations `document.add/get/remove/search` and `graph.create/get`, `graph.node.add/delete/list`, `graph.edge.connect/list`, on five transports: CLI, REPL, sidecar, HTTP and MCP (read-only by default). `init` and `status` set up and check a project |
| Document model | `documentId` (`<namespace>:<local-id>`), `title`, `kind` (one of `adr`, `standard`, `feature`, `checklist`, `summary`, `initiative`, `content`, `vision`, `review`, `memory`, `note`), `path` (data, never read), `body` (full-text searched through FTS5), `facets` (`name:value`, exact match), `tags`. **No required metadata.** Re-ingest is `remove` then `add`; removing an absent id is a no-op |
| Graph model | `graph` (`graphId`, `graphName`), `node` (`nodeId`, `graphId`, `label`), `edge` (`edgeId`, `sourceNodeId`, `targetNodeId`). **Nodes have no kind or properties, and edges have no label.** Self-edges are refused |
| Ingest | **None here.** The stores arrived with `document.add` only. Nothing reads a folder of Markdown |
| Extension | `apps/vscode` (0.3.4) has the language server, notebook, debugger and an engine-host client. **No webview, no tree view, no data-store client**, and no menu on the Explorer context |
| Graph UI | The [graph-explorer feature](../workbench/graph-explorer/graph-explorer.feature.md) is proposed, not started. It owns the webview and graph-library questions (the workbench initiative's decision 3) |
| ADRs | ADR-015 (the stores live here) and ADR-016 (the documentation ingest) are **Accepted** (2026-12-02). The next free number is **ADR-017** |

### Two gaps in the data-store that the explorer cannot work around

1. **No way to list.** `document.search` refuses empty criteria, and there is no `graph.list`. "Run against any
   data-store" needs to enumerate what is in it. The downstream application gets by with one search per `kind`,
   which is workable for documents and impossible for graphs.
2. **A graph store too thin to be indexed by front matter.** A node has only a `label` and an edge has none, so
   the graph cannot carry the metadata the model says indexes it, and cannot tell `supersedes` from `links to`.
   Either the node carries the same metadata as its document, or every graph query joins back to the document
   store (decided: D1).

Both are small changes to the data-store, decided in [D1 and D2](#decisions-the-founders-taken-2026-12-02).

## The features

| Feature | Deliverable | Depends on |
| ------- | ----------- | ---------- |
| **doc-ingest** | An operation that turns a folder, or one `.md` file, into documents (and graph) in a data-store; the Command Palette and Explorer context-menu commands that run it | data-store |
| **doc-graph-explorer** | A VS Code view of any data-store: a graph of its documents and graphs, search, open the file behind a node. Defaults to the documentation ingested into the project's store | doc-ingest; the webview decision |
| **doc-graph-docs** | The documentation for both: a guide, the data-store README's ingest section, the extension README, the website | the other two, as they settle |

## doc-ingest — modelled on the downstream approach

Read from the downstream application's ingest on 2026-12-02 (its names stay out of this repository). What it
does, and what is carried over:

| Downstream behaviour | Here |
| -------------------- | ---- |
| **Everything under `docs/` is in**; the exclusion list is short, each entry says why (`node_modules`, `.git`) | Same. A folder ingest takes every `.md` beneath it, depth-first in a stable order, and names its exclusions in the report |
| **Path is data.** The document's kind comes from where the file is and what it is called, not from its contents | Same rule. The mapping is typedblite's own conventions (`docs/architecture/adr-NNN-…`, `*.feature.md`, `*.initiative.md`, `docs/standards/`, `docs/memories/`, `checklist.md`, `summary.md`), everything else `note` |
| **Id** = `<namespace>:<local-id>`; the namespace is the project the marker names; an ADR keeps `adr-NNN-slug`, the rest is path minus `docs/` and `.md` | Same |
| **Facets from the header block only**: the H1 and the `- **Label:** value` lines before the first `##` or rule. A `**Status:**` further down is prose, not a claim | **Front matter is the index.** The leading `---` YAML block (`kind`, `status`, `date`, `amends`, `depends-on`, `tags`…) is the metadata source, which this repository's documents carry and the downstream's do not. The downstream's `- **Label:**` block is a fallback for a document with no front matter. Only the leading block counts: a `status:` further down is prose |
| A file with no header at all extracts cleanly with zero facets | Same. No metadata is required. A malformed front-matter block is **named in the report**, and the document is still stored (body and path), never dropped |
| One facet per reference, never a list in one facet (exact match is the only way facets are read) | Same |
| **Closed status vocabulary.** A value outside it fails a sweep test by name instead of being repaired | Same. This repository's statuses (seen on 2026-12-02: `complete`, `accepted`, `proposed`, `in-progress`, `active`) are checked against a list the sweep test owns |
| **Re-runnable: replace, never duplicate.** Remove-then-add per document; stale documents (file gone) retired; foreign namespaces swept | Same, with one change: a **single-file** ingest replaces that document and sweeps nothing; a **folder** ingest sweeps only documents whose `path` is under that folder |
| **A report**: total, count by kind, exclusions, files read and not ingested, each named | Same. A malformed file is named, never dropped |
| Extraction is a pure function, with a sweep test over the real corpus | Same. The sweep runs over **this repository's own `docs/`** (118 Markdown files on 2026-12-02), which is also the demo and the e2e fixture |

**Different from the downstream, on purpose:**

- **A graph projection.** The downstream ingest writes facets only. Here ingest also writes the graph: one node
  per document (its id is the `documentId`, so the two stores join on it) and one edge per link or reference:
  a relative Markdown link to another ingested file, or a reference in front matter (`amends`, `depends-on`,
  `supersedes`…). The projection is **derived**: re-ingesting a document rebuilds its node and its outgoing
  edges, and removing a document removes both. A link to a file that was not ingested is reported, not drawn.
  Nodes carry the document's facets and edges carry a relation `label`, both optional (D1).
- **The operation lives in the data-store**, not in a client, so the CLI, REPL, sidecar, HTTP and MCP all get it
  and an agent can ingest too. The palette and context-menu commands are thin callers of the sidecar.
- **The extraction lives in a library the data-store depends on**, not in the document store. The document
  store stays generic: it cannot tell `status:accepted` from `flavour:vanilla`, and that property is protected.

## doc-graph-explorer

- **Opens a data-store**, not a TypeDBLite database. The default is the project's own store (found through the
  marker, as `data-store status` does); a command chooses another project directory.
- **Default view: the documentation graph**, documents as nodes coloured by kind, edges by relation, with
  filters on the front-matter metadata (kind, status, tag, date) that mean the same in the graph and in a
  search, and full-text search through `document.search` over the stored content.
- **Any store**: the explorer also draws any graph in the store's graph store, with nothing assumed about its
  labels. The documentation graph is the default, not the only one.
- **Open the file behind a node**; show a document's facets and its neighbours; follow an edge.
- **Read-only.** The explorer changes nothing. Ingest is its own command, and the explorer offers to run it
  when the store is empty.
- **Bounded.** A store with thousands of documents must not freeze the editor: a node cap with the undrawn count
  reported, as the graph explorer's invariant 4 says.
- **Shares the webview and graph library with the graph explorer.** Whichever starts first decides; the other
  reuses it (workbench decision 3).

## doc-graph-docs

Comprehensive, and written as each feature settles, not at the end:

- `docs/guides/doc-graph.md`: ingest your documentation and explore it, end to end, using this repository's
  own `docs/` as the worked example.
- The data-store README: the ingest operation(s), the extraction rules (kinds, ids, facets, vocabulary), the
  report, and re-run semantics.
- The extension README and `AGENTS.md`: the commands, the menu entries, the settings.
- The website's docs, and a news item when it ships.
- The reference tables (kind mapping, facet names, statuses) generated from the code's own constants where it
  can be done, so they cannot drift.

## 🔴 Invariants every feature is bound by

1. **Ingest never reads outside the folder it was given**, and never writes a file. It reads Markdown and writes
   the stores.
2. **Nothing private in this repository.** The downstream application is "a production application" or "a
   downstream application" in every committed file, commit and PR (see the standing rule).
3. **The document store stays generic.** What an ADR, a status or a feature is lives in the extraction library.
4. **The graph is a projection, never a source.** Nothing is written to the graph store that the documents do
   not say; a graph rebuilt from the same documents is the same graph. Metadata is read from front matter in
   one place and used for both stores.
5. **Re-ingest is idempotent.** Running it twice leaves the store as it was after the first run, and an
   interrupted run leaves no half-document (each document is removed and added as a pair).
6. **The conformance run is untouched** at 1742 of 1756: nothing here changes the engine's answers.
7. **The extension never defines the model.** Kinds, facets and the graph projection come from the library; the
   extension displays them.

## Sequencing

```mermaid
flowchart LR
  adr["ADR-016<br/>(doc-ingest Phase 00)"] --> extract["extraction library<br/>(pure, swept over docs/)"]
  extract --> op["data-store ingest<br/>operation + list/label additions"]
  op --> cmds["palette + context-menu<br/>commands"]
  op --> explorer["doc-graph-explorer"]
  web["webview + graph library<br/>(shared decision)"] --> explorer
  cmds --> docs["doc-graph-docs"]
  explorer --> docs
```

1. **doc-ingest first, alone.** It is proven without VS Code: pure extraction specs, then the operation through
   the real buses on all transports, then the binary against a project outside this repository (as the
   data-store's own `binary.test.mts` does).
2. **The webview decision before the explorer's first phase**, shared with the graph explorer. If the graph
   explorer has not started, this initiative decides it.
3. **doc-graph-docs runs alongside**, one slice per merged phase.

Phases, forward-looking (each is written when it starts):

| # | doc-ingest | doc-graph-explorer |
| - | ---------- | ------------------ |
| 00 | Scope, ADR-016 (records D1 and D2, builds on ADR-015) | Scope; the webview and library choice |
| 01 | Extraction: kind, id, front matter and header facets, references; sweep test over `docs/` | Data-store client in the extension (sidecar; shared with doc-ingest Phase 04, whichever starts first builds it), and the *open a store* command |
| 02 | The ingest operation, documents only: folder and single file, report, re-run and sweep rules; `document.list` (D2) | The documentation graph from the store; render, pan, zoom, filter |
| 03 | Graph projection: nodes and edges, with the node facets and edge label additions (D1), the graph-store operations it needs, and `graph.list` (D2) | Search, node detail, open the file |
| 04 | Palette and Explorer context-menu commands, report shown in the editor | Any graph in the store; the size bound; empty-store offer |
| 05 | Packaging (the data-store bundled in the `.vsix`, D3), e2e, docs | Packaging, e2e, docs |

## Decisions (the founder's, taken 2026-12-02)

All six took the recommendation. Each says what it changes in the build.

| # | Decision | What it means for the build |
| - | -------- | --------------------------- |
| **D1** | **The graph is indexed by front matter through the graph store itself.** A node carries the document's facets and an edge carries a relation `label`, all optional | The graph store gains optional node `facets` and optional edge `label`, backward compatible with every existing store. A graph filter needs no join and works on any store's graph. The metadata is duplicated on purpose, and invariant 4 keeps it honest: both copies come from one extraction. Rejected: leave the graph store as it is and join to the document store by id (a non-documentation graph would show no metadata), and add the edge label alone |
| **D2** | **Listing is two explicit operations:** `graph.list` and `document.list`, both paged with a limit | Added to the data-store on every transport, the MCP server included. `document.search` keeps refusing empty criteria. Rejected: let `document.search` accept empty criteria (it changes a documented, tested rule and still needs `graph.list`), and one search per kind (misses a kind added later) |
| **D3** | **The extension bundles `data-store`** in the `.vsix` and spawns it over the sidecar, as it does the engine host | The palette command works on a fresh install. The `.vsix` grows by the data-store's bundle, and the extension and data-store versions move in lockstep (they already do). Rejected: require a global install, and bundle plus an override setting (one more setting to document and test, no reason yet) |
| **D4** | **The Doc-Graph Explorer is not the 1.0.0 graph explorer** | It ships as a minor release before 1.0.0. The TypeDBLite graph explorer (a Studio-style view of a TypeDBLite store) keeps the 1.0.0 milestone, and the two share one webview. The release plan and the roadmap need a line about the doc-graph release; the 1.0.0 wording stays |
| **D5** | **ADR-015 is accepted** | Done in [#166](https://github.com/typedblite/typedblite/pull/166). ADR-016 builds on an Accepted ADR |
| **D6** | **The corpus is Markdown under the folder or file given, and nothing else** | The ingest behaves the same for any project. No review artifacts, no packaged how-to pages. A later feature can add a source |

### Follow-ups these decisions create

- **ADR-016** (doc-ingest Phase 00, accepted 2026-12-02) records D1 and D2, since both change the data-store's public surface.
- **The release plan and `docs/development/releasing.md`** say 1.0.0 is the live-data graph explorer. They stay true under D4, but should name the minor release that comes before it.
- **The webview and graph library** are still the graph explorer's open question (workbench decision 3). Whichever feature starts first decides it; D4 only says the two share it.

## Out of scope

- Ingesting anything but Markdown (code, PDFs, issues).
- Editing documents through the explorer, or writing back to the files.
- A hosted or multi-user service; syncing a store between machines (the replication that exists applies, but
  nothing here builds on it).
- Natural-language question answering over the documents. The MCP server already exposes search to an agent.
- A different graph database. The graph store is the store.

## Key documents

- [Workbench initiative](../workbench/workbench.initiative.md) and
  [graph explorer](../workbench/graph-explorer/graph-explorer.feature.md): the webview decision, the size bound
- [ADR-015](../../architecture/adr-015-the-document-and-graph-stores-live-in-this-repository.md): where the stores live
- [`apps/data-store/README.md`](../../../apps/data-store/README.md): the operations, the data layout, the transports
- [Multi-Phase Lifecycle Standard](../../standards/governance/multi-phase-lifecycle-standard.md)
