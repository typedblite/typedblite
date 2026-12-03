---
kind: feature
status: accepted
decided-by: [adr-016]
title: Documentation Ingest
feature: doc-ingest
branch: feat/doc-ingest
initiative: doc-graph
depends-on: [data-store]
---

# Documentation Ingest — Feature Doc

> **Status:** ✅ Accepted 2026-12-02. Phase 00 is complete (ADR-016 accepted, the open questions answered, the table below
> re-verified); Phases 01 to 05 are built · **Written:** 2026-12-02 · **Branch:** `feat/doc-ingest`, from `main` (cut 2026-12-02
> at `ef251f8`) · **Depends on:** the [`data-store` app](../../../../apps/data-store/README.md) (merged) · **Governed by:**
> [ADR-016](../../../architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md) (Accepted
> 2026-12-02)
>
> Request, 2026-12-02: *a documentation ingest into a data-store, as a command from the Command Palette and the Explorer
> context menu, at folder level and at single `.md` document level, modelled on how a production application ingests
> its documentation.*
>
> **The founder's model (2026-12-02):** the document store keeps each `.md` file's content for full-text search; the
> graph store is a projection of the documents' links and references; and both are indexed by the metadata in the
> front matter.
>
> **A feature in the [Doc-Graph initiative](../doc-graph.initiative.md)**, and the one the others wait for: the
> [explorer](../doc-graph.initiative.md#doc-graph-explorer)'s default view is empty without it.

## Process

Per the [Multi-Phase Lifecycle Standard](../../../standards/governance/multi-phase-lifecycle-standard.md).
`feat/doc-ingest` is cut from `main` when Phase 00 starts. Each phase branch, `phase/doc-ingest/<NN>-<slug>`, is cut from
it and merges back into it. Each phase's checklist is written when that phase starts.

## Motivation

A project's documentation is a corpus with structure that nothing reads. The Markdown carries front matter (a kind, a
status, a date), and its words link to each other and name each other (`extends: [adr-008]`, a link to a feature
document). Today a person finds a decision by remembering where it is, and an agent finds it by guessing a file name.

The `data-store` can already hold documents and graphs. What it lacks is the step that turns a folder of Markdown into
them, so that:

- **a search** finds a decision by what it says, and filters by what it is (`status:accepted`, `kind:adr`);
- **a graph** shows what amends what, and which features depend on which;
- **an agent** reaches both through the MCP server it already has.

## What the ingest is

One command, `documentation.ingest`, given the path of a folder or of one `.md` file:

1. **Reads** the Markdown (nothing else, and nothing outside the path).
2. **Extracts** each file into a document: id, title, kind, path, body, facets. Front matter is the metadata source.
3. **Stores** the document, updating any earlier copy in place, so the full text is searchable. Each document has a
   **revision** beside its id, calculated by `@typedblite/content-revision`, and content that has not changed is not written.
4. **Projects** a node per document, carrying the same facets and the revision it was projected from, and an edge per link
   or reference, labelled.
5. **Reports** what it did, and every file or reference it could not make sense of.

It runs from the CLI, REPL, sidecar, HTTP and MCP like every other operation, and the extension's palette and Explorer
commands call it over the sidecar (Phase 04).

## The model it is built on

It is carried over from how a production application ingests its own documentation, read on 2026-12-02. (That application
is not named in this repository.)

| Carried over | How it is applied here |
| ------------ | ---------------------- |
| **Everything under the folder is in**; the exclusions are few and each is named | `node_modules` and `.git`, named in the report |
| **Path is data**, and the kind comes from it | Front matter's `kind` wins when it is one of the store's eleven; the path rule is the fallback ([ADR-016 D5](../../../architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md)) |
| **Namespaced ids** | `<project>:<local-id>`, the project being the marker's |
| **Facets come from the header only**, one facet per reference | From the **front matter**, then the header block under the H1 when there is none. A `status:` lower in a file is prose |
| **A closed status vocabulary that fails a sweep by name** | The sweep test over `docs/` owns the list; the ingest stores what it finds |
| **Re-runnable: replace, never duplicate**, and retire what is gone | A file updates its own document; a folder also retires documents under it that are no longer on disk. Unchanged content is not written, so a re-run changes no revision |
| **A report** that names what was read and not ingested | Plus unresolved references, malformed front matter, and what was retired |

**Different on purpose.** It writes a **graph** (the downstream writes facets only); a document has a **revision** from
`@typedblite/content-revision`; the operation is in the
**data-store**, so an agent can run it; and the extraction is a library the document store does not depend on, so the
store stays generic.

## What already exists: verified on disk 2026-12-02

This is load-bearing. Check it again before relying on it. It was **re-verified in Phase 00 against `main` at `ef251f8`**:
every row held, and only the front-matter counts moved.

| Thing | State |
| ----- | ----- |
| Documents | `document.add/get/remove/search`. A document has `documentId` (`<namespace>:<local-id>`), `title`, one of 11 `kind`s, `path`, `body`, `facets`, `tags`. **No revision.** Re-ingest is `remove` then `add`, and `document.add` is one `insert` |
| Graphs | `graph.create/get`, `graph.node.add/delete/list`, `graph.edge.connect/list`. A node has an id, a graph and a label; an edge has an id and two nodes. **No label on an edge, no metadata on a node** |
| Deleting | **`graph.node.delete` leaves the node's edges behind** (checked on a scratch store), and **there is no `graph.edge.delete`**. A relation can be deleted by a TypeQLite `delete $e`, so the engine allows it |
| Schema changes | Re-applying the graph schema with two extra attributes to a store that already held nodes and an edge **succeeded and kept the rows**. The schema applies on open, so no migration step is needed |
| Listing | `document.search` refuses empty criteria. There is no `graph.list` and no `document.list` |
| Front matter in this repository | 94 of 120 Markdown files under `docs/` (re-counted in Phase 00). Keys seen: `status`, `kind`, `feature`, `phase`, `decision-owners`, `date`, `extends`, `title`, `initiative`, `decided-by`, `branch`, `depends-on`, `operationalises`, `features`, `applies-to`, `amends`. Kinds seen: `adr`, `checklist`, `feature`, `initiative`, `standard`, `summary`. Value forms: scalars and inline lists (`[a, b]`, `[]`). No block lists, no nested maps. Statuses seen: `complete` 76, `accepted` 13, `active` 2, `in-progress` 2, `proposed` 1 |
| Revisions | `@typedblite/content-revision` (published, no framework) gives `computeRevision({ state, parent })`, a `generation-digest` string, from an entity state of `{ type, attributes: [{type, value}], roles }`. The runtime's change log already uses it for every entity. The encoder sorts attributes, so facets and tags (repeated attributes) fit as they are, and the digest **includes the parent**: identical content written again would still produce a new generation, so an unchanged document must be detected, not rewritten |
| Transactions | `TypeDBLiteDatabase.transaction(work)` exists on the Node host, so an update can be one transaction |
| A project's name | The marker's `project.json` carries it (`data-store init` writes it) |
| The extension | `apps/vscode` has **no data-store client and no Explorer context menu** (its menus are `commandPalette` and `notebook/toolbar`). It spawns the engine host over a sidecar client, which is the shape the data-store client takes |

## 🔴 The invariants every phase is bound by

**1. The ingest reads only inside the path it was given, and writes no file.** A path outside the project root is
refused. Symbolic links are not followed.

**2. The document store stays generic.** What an ADR, a status or a feature is lives in the extraction library. The
store gains no knowledge of any of it.

**3. The graph is a projection, never a source.** Nothing is in the graph that the documents do not say. A graph rebuilt
from the same documents is the same graph, and the metadata is extracted once, in one place, for both stores.

**4. Re-ingest is idempotent.** Running the same ingest twice leaves the stores, and every revision, as the first run did. An
interruption leaves each document at its old content or its new one, never missing and never half written.

**5. A problem is data, not a failure.** A malformed front-matter block, an unresolved reference or an unrecognised kind
is in the report with its file, and the run goes on. The exit code is 0 unless the ingest could not run at all.

**6. Nothing private in this repository.** The downstream application is "a production application" in every committed
file, commit and PR.

**7. A revision is calculated by the document store, never supplied.** It comes from `@typedblite/content-revision` over
everything in the document except its id and the revision itself, so a stored revision always describes the stored content,
whoever wrote the document. The library's algorithm is not changed here (its own invariant stands).

**8. The conformance run is untouched** at 1742 of 1756 ([ADR-005](../../../architecture/adr-005-typedb-s-behaviour-specification-is-typedblite-s-conformance-oracle.md)):
nothing here changes the engine's answers.

## Goals

1. **Extraction as a pure function**: path and text in; document, facets, references and links out. Proven over this
   repository's own `docs/`.
2. **`documentation.ingest` for a folder and for one file**, updating and retiring as described, with a report that counts
   documents added, updated and unchanged.
3. **A revision on every document**, calculated with `@typedblite/content-revision`, and carried by each node projected from it.
4. **A projected graph**: a node per document with the document's facets, a labelled edge per resolved reference or link.
5. **The data-store additions** that needs: `doc-revision` and `document.update`, node facets and revisions, edge labels,
   `graph.node.update`, `graph.edge.delete`, a `graph.node.delete` that removes the node's edges, `graph.list` and
   `document.list`.
6. **Two commands in VS Code**: *Ingest documentation* on the Command Palette and on the Explorer's context menu for a
   folder and for a `.md` file, showing the report.
7. **The data-store bundled in the extension**, spawned over its sidecar.
8. **Documentation** for all of it (the `doc-graph-docs` feature, one slice per merged phase).

## Definition of done

Each item names where it is to be proven. "e2e" means `nx run typeqlite-vscode:e2e` against the packaged `.vsix`.

- [x] Extraction specs, run without a store: front matter (scalars, inline lists, `[]`, quoted values), the header-block
      fallback, a malformed block, kind and id rules, reference resolution, link resolution, fenced code ignored.
      *Evidence:* Phase 01 checklist.
- [x] 🔴 **A sweep over this repository's `docs/`**: every file extracts, every `status` is in the vocabulary the test owns,
      every `kind` is one of the store's, and the count by kind is asserted so an under-extraction shows as a shape.
      *Checked to fail:* a deliberately wrong status, kind or reference key makes it fail by name.
      *Evidence:* Phase 01 checklist (the sweep and its checked-to-fail cases).
- [x] `documentation.ingest` on a folder and on a file, through the real buses on all five transports, against a project
      outside this repository (the data-store's own binary test shape).
      *Evidence:* Phase 02 checklist (all five transports).
- [x] Running it twice leaves the document and graph counts unchanged. A file's ingest sweeps nothing; a folder's retires a
      deleted file's document, its node and every edge touching it, and touches nothing outside the folder.
      *Evidence:* Phases 02 and 03 checklists.
- [x] 🔴 **A run killed part-way** leaves every document at its old content or its new one (never missing, never half written),
      and the next run finishes the job.
      *Evidence:* Phase 02 kill test, extended in Phase 03 to the graph phase (it found the node-before-document order).
- [x] A reference that matches nothing, or several documents, is in the report and draws no edge.
      *Evidence:* Phase 01 and 02 checklists.
- [x] 🔴 **Revisions**, in the document store's domain specs: a new document is `1-…`; an update is the parent's generation plus one;
      the state hashed excludes the id and the revision, so changing either alone changes nothing; facet and tag order do not
      change a revision; **the same content on the same parent gives the same revision on two stores**; a caller cannot supply
      a revision. *Checked to fail:* hashing the id, or leaving a tag out, makes a spec fail.
      *Evidence:* Phase 02 checklist.
- [x] Ingesting twice changes **no revision** and writes nothing the second time (the report says `unchanged`); changing one
      byte of a body gives a new generation; a node's revision equals its document's after an ingest and differs from it before
      the ingest corrects a stale node.
      *Evidence:* Phases 02 and 03 checklists.
- [x] A document stored **before** revisions existed is read as having none, gets `1-…` on its next changed write, and is left
      alone while unchanged.
      *Evidence:* Phase 02 checklist.
- [x] `document.update` is one transaction. `graph.node.update` keeps the node's incoming edges; `graph.node.delete` removes every edge touching the node;
      `graph.edge.delete` removes one. All three appear in `--help`, the REPL and the MCP tool list, and the MCP
      read-only tier lists none of the writes.
      *Evidence:* Phases 02 and 03 checklists; acceptance covers every command and query.
- [x] A store created **before** the schema addition opens, keeps its rows, and takes node facets and edge labels. 🔴 **Two
      nodes replicate a node with facets and an edge with a label**, including one that has not yet applied the new
      schema (ADR-016 leaves what it does unchecked).
      *Evidence:* Phase 03 measurements (old-schema-peer, graph-schema).
- [x] The palette command and the Explorer context-menu entries run the ingest and show its report. *e2e.*
      *Evidence:* The Explorer entries by the Phase 05 e2e case; the palette's `docs/` default and folder picker by `ingest.test.ts`, since a picker cannot be driven from the extension API.
- [x] The packaged `.vsix` runs `data-store` with no global install. *e2e, on a fresh runner.*
      *Evidence:* Phase 05: the e2e installs the `.vsix`, and the CI `vscode e2e` job ran it on a fresh runner.
- [x] 🔴 The conformance run is unchanged at **1742 of 1756**.
      *Evidence:* No file under conformance, runtime, language, session or node-host changed in any phase.
- [x] `AGENTS.md`, the README, the data-store README and the project overview memory name the ingest.
      *Evidence:* AGENTS.md, the data-store and extension READMEs (Phase 05), and the project overview.
- [x] Build, typecheck and test are green for everything touched, from a clean tree.
      *Evidence:* Phase 05 gate 14 of 14 on a clean tree; CI green on #178.

## Out of scope

- **The explorer**, its webview and its graph library: the [doc-graph-explorer](../doc-graph.initiative.md#doc-graph-explorer)
  feature.
- **Anything but Markdown**: code, PDFs, issues, code-review output, packaged how-to pages.
- **Live refresh** when a file changes, and ingesting from a Git revision. Ingest is a command someone runs.
- **Editing a document through the stores**, or writing back to a file.
- **Natural-language questions over the documents.** The MCP server already exposes search to an agent.

## Decisions taken in Phase 00 (the founder's, 2026-12-02)

The founder accepted ADR-016 as written and answered the five questions the first draft left open. All five took the
recommendation.

| # | Question | Decision | What it means for the build |
| - | -------- | -------- | --------------------------- |
| 1 | The operation's name and shape | **`documentation.ingest`, one `path` input** | One descriptor. A folder and a file are told apart by what the path is. Rejected: two operations (more words in `--help`, two descriptors for one idea) and `document.ingest` (it also writes the graph, so the name understates it) |
| 2 | Ingesting a file that no longer exists | **Refused with "not found"** | The error says to ingest the containing folder to retire a deleted file's document. Retirement happens only in a folder ingest, so a mistyped path can never remove a document |
| 3 | The title when the front matter and the H1 differ | **The front matter's `title`, then the H1, then the file name** | The front matter is the metadata both stores are indexed by, so it wins |
| 4 | Whether a node carries the document's revision | **Yes** | `node-revision` on `graph-node` (ADR-016 D8 and D12). A stale projection is visible, and a re-ingest corrects a node whose revision moved |
| 5 | The extension's default folder | **The workspace's `docs/` when it exists, else ask** | The palette command offers `docs/` in one step and shows a folder picker when there is none. The Explorer context-menu entries always use the item that was clicked |

## How this gets proven

**The extraction is proven without a store.** Pure functions, with specs, and a sweep over a real corpus that fails by name.

**The operation is proven through the buses, then the binary.** The same assertions on every transport, then the built
binary spawned in a project outside this repository, as `apps/data-store/test/binary.test.mts` does.

**A re-run is proven by counts and by a kill.** Counts before and after a second run, and a run stopped between a
document's removal and its addition.

**The extension is proven through its commands.** The e2e runs the palette command and the context-menu entry against the
packaged `.vsix` and reads the report back; it does not assert pixels.

## Phase plan

| # | Phase | Status | Summary |
| - | ----- | ------ | ------- |
| 00 | [Scope, accept ADR-016, answer the open questions, re-verify the table above](phases/00-scope-and-adr/summary.md) | Complete (2026-12-02) | |
| 01 | [Extraction: front matter, header fallback, kind, id, references, links; the sweep over `docs/`](phases/01-extraction/summary.md) | Complete (2026-12-02), pending CI and merge | [summary](phases/01-extraction/summary.md) |
| 02 | The ingest, documents only: folder and file, report, update and retire, the document `revision` and `document.update`, `document.list`, all five transports | Complete (2026-12-03), merged in #175 | [summary](phases/02-ingest/summary.md) |
| 03 | The graph: node facets, edge labels, `graph.node.update`, `graph.edge.delete`, the cascade, `graph.list`, the projection, replication | Complete (2026-12-03), merged in #176 | [summary](phases/03-graph/summary.md) |
| 04 | VS Code: the data-store client, the palette command, the Explorer context menu, the report | Complete (2026-12-03), merged in #177 | [summary](phases/04-vscode/summary.md) |
| 05 | Packaging (the data-store in the `.vsix`), e2e, docs | Complete (2026-12-03), merged in #178 | [summary](phases/05-packaging/summary.md) |

## Phase intent

This is a forward plan. Each phase's checklist is written when that phase starts.

**00: Scope and the ADR.** *Done:* the founder accepted ADR-016 and answered the open questions (above), the table of what exists
was re-checked against `main` and the front-matter survey re-run, and `feat/doc-ingest` was cut.

**01: Extraction.** A new `libs/doc-ingest/domain` with no framework and no file system. The small YAML subset, the
header-block fallback, the closed reference-key list, the path rules, id rules, link extraction that ignores fenced code,
and reference and link resolution against a set of known documents. The sweep over `docs/`, checked to fail.

**02: The ingest, documents only.** The application and infrastructure libraries and the `documentation.ingest`
descriptor. The corpus reader, the report, update-and-retire for a file and for a folder, and `document.list`. **The revision
lives here**: `doc-revision` and `document.update` in the document store, calculated with `@typedblite/content-revision`,
with the unchanged-content rule and the old-store check. The graph is not written yet. The kill test lives here.

**03: The graph.** The store additions of ADR-016 D8, each on every transport, then the projection in the ingest, with each
node carrying the revision of the document it was projected from. The sidecar spec in `apps/data-store` that sends `graph.list` as a
throwaway unknown request changes to a different unknown name, since the operation will exist.
The old-store and two-node replication checks live here, because they decide whether D8 is safe to ship.

**04: VS Code.** A data-store client in the extension, shaped like its engine-host client. *Ingest documentation* on the
palette and on the Explorer's context menu for a folder and for a `.md` file, and the report shown. The client is shared with the explorer's Phase 01: whichever starts first builds it, and the other reuses it.

**05: Packaging.** The data-store bundled in the `.vsix` and found at run time. The e2e cases. The README, the data-store
README, `AGENTS.md`, and the guide the `doc-graph-docs` feature writes.

## Deferred

Anything a phase defers is recorded here, not only in a commit message.

- **The reference-style link** (`[text][ref]` with a `[ref]: target.md` definition), from Phase 01. No document in `docs/` writes one
  to a Markdown file. Trigger: a corpus that uses them.
- **Interpreting a header block's values** (a status qualifier, a list of links under `Extends:`), from Phase 01. The fallback
  reads each value as text; only front matter draws reference edges. Trigger: a header-block document that must be an edge.
- **Telling a link to a file outside the corpus from a link to a file that is gone**, from Phase 02. Both are an `unresolved-link`;
  all 51 on `docs/` name files that exist. Phase 04 showed the report and did **not** split them in the data store: the extension
  counts links apart from problems and lists them last ([summary](phases/04-vscode/summary.md) decision 4). Trigger: a real dangling
  link that the list hides, or a second consumer of the report that cannot take that line.
- **`amended-by` as a reference key**, from Phase 01. It is a facet today. Trigger: a decision to extend ADR-016 D7's list.

## Key documents

- [Doc-Graph initiative](../doc-graph.initiative.md): the model, the decisions D1 to D6, the sequencing
- [ADR-016](../../../architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md): what this feature decides
- [ADR-015](../../../architecture/adr-015-the-document-and-graph-stores-live-in-this-repository.md): where the stores live
- [`apps/data-store/README.md`](../../../../apps/data-store/README.md): the operations, the data layout, the transports
- [ADR-003](../../../architecture/adr-003-typedblite-change-log-and-sync-as-a-port.md): the change log, which the new
  attributes replicate through, and the revision model D12 reuses
- [`libs/content-revision`](../../../../libs/content-revision/README.md): `computeRevision`, the revision format and its invariants
- [ADR-006](../../../architecture/adr-006-an-attribute-is-stored-once-per-type-and-value.md): why a facet is an attribute
- [Multi-Phase Lifecycle Standard](../../../standards/governance/multi-phase-lifecycle-standard.md)
