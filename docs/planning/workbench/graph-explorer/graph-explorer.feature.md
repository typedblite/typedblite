---
kind: feature
status: in-progress
decided-by: [adr-017]
title: TypeQLite Graph Explorer
feature: graph-explorer
branch: feat/graph-explorer
initiative: workbench
depends-on: [editor, engine-host]
---

# TypeQLite Graph Explorer — Feature Doc

> **Status:** 🚧 Phase 00 complete, [ADR-017](../../../architecture/adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md) accepted · **Written:** 2026-11-12 · **Branch:** `feat/graph-explorer`,
> from `main` (cut 2026-12-03 at `5c77e33`) · **Depends on:** [TypeQLite Editor](../../editor/editor.feature.md)
> (complete) · **Governed by:** [ADR-017](../../../architecture/adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md) (accepted)
>
> Request, 2026-11-12: *a graph explorer, modelled after TypeDB Studio.*
>
> **A feature in the [Workbench initiative](../workbench.initiative.md).** The editor's feature
> document said an initiative would earn its place once "result tables, browsing a live store's
> schema, transactions and a graph view" were taken on. This is that work. It shares **a host that
> runs the engine for the editor** with the [debugger](../debugger/debugger.feature.md) and the
> [notebook](../notebook/notebook.feature.md), and the initiative builds that host first, as the
> [engine host](../engine-host/engine-host.feature.md) feature. This document no longer owns it.

## Process

Per the [Multi-Phase Lifecycle Standard](../../../standards/governance/multi-phase-lifecycle-standard.md).
`feat/graph-explorer` is cut from `main` when Phase 00 starts. Each phase branch,
`phase/graph-explorer/<NN>-<slug>`, is cut from it and merges back into it. Each phase's checklist
is written when that phase starts. Questions for the founder are asked in Phase 00.

## Motivation

The editor shows what a schema *says*. Nothing in this repository shows what a store *holds*.
Today, the only way to look at data is to type a query into the CLI's REPL and read the rows it
prints as text. A thing prints as `entity:person:#3`, and a relation's role players cannot be seen
unless the query asks for each one.

TypeQLite describes a graph: things linked by relations through roles, with attributes owned by
type and value. Reading one as a graph shows the structure, and lets you explore it by expanding a
node instead of writing the next query. TypeDB users already know this from TypeDB Studio.

## The model: TypeDB Studio

Studio is TypeDB's own IDE. It is a web application written in Angular, with a desktop build made
with Tauri, and is licensed under MPL-2.0. Researched on 2026-11-12 from
[the Studio manual](https://typedb.com/docs/manual/studio) and
[its repository](https://github.com/typedb/typedb-studio). Re-check it before Phase 00, because
the web app always serves the latest release.

| Studio | What it does | Here |
| ------ | ------------ | ---- |
| **Connection** | Address and credentials, or a connection string, to a TypeDB server's HTTP endpoint | **Different by nature.** TypeDBLite is embedded: there is no server to connect to. "Connecting" means opening a database file, or an in-memory store with the workspace schema applied |
| **Database menu** | Select, create or delete a database; load a sample dataset | Open, create or close a database file. Sample datasets are deferred |
| **Transaction control** | *Auto*: one transaction per query, its type found from the query. *Manual*: read, write or schema; Open, Commit, Rollback, Close; a `*` marks uncommitted changes | Both modes. `beginTransaction`, `commitTransaction` and `rollbackTransaction` exist. Auto mode needs the CLI's statement classification, moved somewhere shared |
| **Query tool** | A schema pane, an editor with tabs, results, and history. Run with Ctrl+Enter. A row limit of 10 to 100,000, defaulting to 100 | The editor already exists: the `.tql` file. Add **Run** on a statement (a command, a CodeLens and Ctrl+Enter) and a results panel |
| **Results: Log, Table, Graph, Raw** | Log is console text. Table shows one row per answer, or a fetch's top-level keys. Graph is for `match` without `fetch`, and for `insert`. Raw is the JSON response | **The same four views.** Log shows execution facts (ADR-004). Table shows rows. Graph shows concepts. Raw shows the engine's report as JSON |
| **Graph visualization** | Entity: rounded rectangle. Relation: diamond. Attribute: ellipse. Role: gray. Edges for `has`, `links` (labeled with the role), `isa`, `sub`, `owns`, `relates` and `plays`. Zoom, pan, drag; click to highlight a node's neighbourhood; search by iid, value, type or label | The same shape conventions, which TypeDB users already read, in this project's own theme |
| **Expand** | Right-click a node: *Load relations*, *Load links* or *Load attributes*, either for this node or for every node of its type | **The core of exploring.** Each expansion is a TypeQLite query pinned by `iid` |
| **Schema tool** | Draws types and only their *declared* `sub`, `owns`, `relates` and `plays` edges; inherited ones are not drawn | `schemaSnapshot()` already returns exactly these edges |
| **Schema pane** | A tree with find, expand and collapse all, flat or hierarchical view, view the schema as text, and refresh | A native VS Code tree view |
| **Data explorer** | Browse instances in tables and detail views, and follow connections without writing queries | Browse by type. A detail view of one thing. Following a connection is an expansion |
| **History and saved queries** | History is kept in memory for the session. Saved queries are stored locally | Both |
| **Export** | Copy or download as JSON or CSV; save the graph as PNG | JSON and CSV first. PNG later |
| Agent mode, user manager | Natural language to TypeQL using OpenAI; server user accounts | **Out of scope** |

**This is modelled on Studio, not a copy of it.** It does not reuse Studio's name, assets or theme:
those are TypeDB's product identity. Licensing does not block reuse: TypeDBLite is MPL-2.0, the
same as Studio, so a Studio source file *could* be brought in. It would keep its MPL header, just as
the vendored behavior specification does. Phase 00 records any file that is. The shape conventions
are TypeDB's visual vocabulary, not Studio artwork.

## What already exists — verified on disk 2026-11-12

This is load-bearing. Check it again before relying on it.

| Thing | State |
| ----- | ----- |
| Answers | `query()` returns `rows` of `TypeDBLiteValue` cells, each carrying its kind, `type` and `iid` (an attribute: `type` and value). **Re-checked 2026-12-03: through the engine host every cell is a string** (`entity:person:#1`; an attribute is only its value, `Ada`), so the structure is lost at `libs/session`'s `render`. ADR-017 D4 adds a structured form beside `rows`. A `fetch` returns `documents` (JSON) |
| Attribute identity | Stored once per type and value ([ADR-006](../../../architecture/adr-006-an-attribute-is-stored-once-per-type-and-value.md)) and has **no iid**. Its node key is `(type, value)` |
| Pinning by iid | **Verified 2026-12-03:** `let $i = iid($x)` answers an iid (`0x1e0000000000000001`) and `match $x iid 0x1e0000000000000001; select $x;` returns the thing. The `#1` in a cell is the engine's row number, not that iid |
| Role names in answers | **Verified 2026-12-03:** `match $e isa employment, links ($r: $x); select $e, $r, $x;` answers one row per player with the role (`type:employment:employee`). No grammar change |
| Schema | `schemaSnapshot()` returns `types`, `relations`, `attributes`, `owns`, `parents`, `valueTypes`, `roles`, `plays` and `annotations`, and the engine host's `schema.get` answers it. **Verified 2026-12-03: declared edges only (a subtype does not inherit its parent's `owns`). This is the schema graph, already as data** |
| Reading a thing | `attributesOf(iid, attribute)` is public. Reading a relation's role players, or the relations a thing plays in, goes through a query |
| Transactions | `beginTransaction`, `commitTransaction` and `rollbackTransaction` on the interpreter. `SqliteEngine` wraps them, and the async `define`, `execute` and `query` |
| Statement classification | Now in `@typedblite/session` and answered by the host's `statement.classify` (the engine host feature moved it out of the CLI) |
| Live changes | The change log and change stream (ADR-003) publish every write as a revision over SSE. **A graph could refresh when the store changes**, but nothing uses them for that yet |
| SQLite outside Node | `SqliteDatabase` is an interface. The runtime README says "a WASM SQLite binding running synchronously inside a Web Worker satisfies this interface", so **the engine could run inside a browser** |
| Extension | [`apps/vscode`](../../../../apps/vscode) has notebooks, a debugger and *Ingest Documentation*, and still **no webview, no tree view and no CodeLens** (checked 2026-12-03). It never loads the runtime |

## What the engine host gives it, and what it adds

The explorer runs on the [engine host](../engine-host/engine-host.feature.md): open a database, run
a statement in auto or manual transactions, return rows, facts and refusals. The host also owns
the **one statement classifier** (define, read, write), moved out of the CLI.

- **Not shared: the rule for writes.** The debugger avoids the question by always running in
  `:memory:` ([its invariant 4](../debugger/debugger.feature.md#-the-invariants-every-phase-is-bound-by)).
  The explorer opens real stores, so it keeps its own rule (invariant 3 below). If copying a store
  into memory is built for the debugger, the explorer could reuse it for a "scratch copy" mode.

## 🔴 The invariants every phase is bound by

**1. The explorer reads through TypeQLite, and only through it.** Every table, graph, expansion
and detail view comes from `query()` or `schemaSnapshot()`. There is no SQL against the store
and no read path private to the explorer. This makes every expansion a query the user could have
typed, so the **Log** view shows it, and a bug in the explorer can be reproduced in the REPL. If
the explorer needs something TypeQLite cannot ask, that is a grammar question, decided
caller-first.

**2. The explorer changes nothing about the engine's answers.** It adds no runtime behavior. Any
runtime change it does need (an export, a role-variable construct) goes through the usual path,
and the conformance run stays at **1742 of 1756**
([ADR-005](../../../architecture/adr-005-typedb-s-behaviour-specification-is-typedblite-s-conformance-oracle.md)).

**3. Nothing is written unless the user chose to write.** In auto mode a write commits, as it does
in Studio. That is the user's choice, so the transaction control always shows which mode is on.
Manual mode shows uncommitted changes. Expanding a node is always a read.

**4. A graph is bounded.** Every query the explorer runs has a row limit (Studio's default is 100).
An expansion of "every node of this type" reports how many nodes it did not draw. A store with
200,000 things must not freeze the editor.

**5. The extension still never defines TypeQLite** (the editor's invariant 2). Statement
classification, value rendering and type kinds all come from the runtime and the language library.

## Goals

1. **Open a database** from the editor: a file, or an in-memory store with the workspace schema
   applied, with auto and manual transactions.
2. **Run a statement** from a `.tql` file and see its answers as **Log**, **Table**, **Graph** and
   **Raw**.
3. **A schema view**: a tree of types, plus a graph of their declared `sub`, `owns`, `relates` and
   `plays` edges.
4. **An answer graph**: things, relations and attributes as nodes, with `has` and `links` edges,
   roles labeled. Zoom, pan, drag, highlight a neighbourhood, and search.
5. **Exploring**: expand a node's relations, links or attributes, for that node or for every node of
   its type. Browse the instances of a type, and open the detail of one thing.
6. **History, saved queries and export** to JSON and CSV.

## Definition of done

Each item names where it is to be proven. "e2e" means `nx run typeqlite-vscode:e2e` against the
packaged `.vsix`.

- [x] 🔴 **Every phase that ships something a user can reach in VS Code ships an e2e case for it in that phase**, not in Phase 07.
      Its checklist has the item *an e2e case runs this in a real VS Code against the packaged `.vsix`, or this says why it cannot*
      (for example, a notification or a webview's pixels are not reachable from the extension API: assert what is, and say what
      is not). Phase 07 adds only the cases that need the finished package. A phase is not complete with that item unticked.
      The model is `doc-ingest` Phases 04 and 05: run the command as the UI does, then assert on what it stored.
- [x] Engine-host specs, run without VS Code: open, define, write, read, commit, roll back, close;
      auto mode classifies statements the same way the CLI does.
- [x] A read run from a `.tql` file shows its rows in the Table view and its facts in the Log view.
      *e2e.*
- [x] Answers become a graph model (nodes and edges) through a pure function with its own specs.
      Each entity, relation and attribute gives one node; attributes are keyed by `(type, value)`;
      each role player gives a `links` edge labeled with its role.
- [x] Each expansion is a spec'd TypeQLite query, and the Log view shows the query it ran.
- [x] The schema graph from `schemaSnapshot()` matches a fixture schema's declared edges exactly,
      and draws no inherited edges.
- [x] An expansion past the row limit reports how many nodes it did not draw.
- [x] A write in manual mode is gone after Rollback, and present after Commit. *e2e.*
- [x] The webview renders a graph from a fixture store, and expanding a node adds its neighbors.
      *e2e, asserted through the webview's message protocol rather than pixels.* Proven by the Graph and exploring cases (Phases 04, 05).
- [x] 🔴 The conformance run is unchanged at **1742 of 1756**. Checked in Phase 07 with `nx run typedblite-conformance:report`; nothing under `libs/runtime`, `libs/language`, `libs/node-host` or `libs/conformance` changed in source (only specs and typecheck targets, #183).
- [x] `AGENTS.md`, the README and the project overview memory name the explorer.
- [x] Build, typecheck and test are green for everything touched, from a clean tree.

## Out of scope

- **Agent mode** (natural language to TypeQL) and the **user manager**. TypeDBLite has no server
  and no accounts.
- **Connecting to a TypeDB server.** This explores TypeDBLite stores. TypeDB has Studio.
- **A standalone web or desktop app.** VS Code first. The graph UI is a plain web bundle talking to
  the engine through a message protocol, so it *could* be hosted in a page with WASM SQLite later.
- **Editing data through the graph** (drag to link, delete a node). Writes are statements the user
  writes.
- **Sample datasets.** Deferred until there is a dataset worth shipping.
- **A downstream application's store app.** It has its own client. Exploring that store is that application's
  work, built on this feature's host protocol.

## Open questions for Phase 00

These are for the founder.

1. ~~**Initiative or feature?**~~ **Decided 2026-11-17:** the [Workbench initiative](../workbench.initiative.md).
2. ~~**Where the engine runs.**~~ Moved to the [engine host](../engine-host/engine-host.feature.md).
3. ~~**Graph library.**~~ **Decided 2026-12-03: Cytoscape.js** (MIT), over Syncfusion Diagram (proprietary, per-developer
   registration, redistribution in a `.vsix` unconfirmed) and Sigma.js ([the comparison](phases/00-scope-and-adr/options-graph-library.md)).
4. ~~**The UI's framework inside the webview.**~~ **Decided 2026-12-03: none**, plain DOM and TypeScript.
5. ~~**Live refresh.**~~ **Decided 2026-12-03: only when asked.** Revisit after the explorer ships.

## How this gets proven

**The data is proven without a screen.** Answers to graph model, snapshot to schema graph, and
node to expansion query are each pure functions with specs over fixture stores. Rendering then has
little logic left to break.

**The host is proven without VS Code**, as a protocol driven from plain Node, the way
`server.test.ts` drives the language server.

**The webview is proven through its messages.** The e2e opens the panel, posts the protocol's
messages, and asserts the model it reports. Pixel tests are not used.

## Phase Plan

| # | Phase | Status | Summary |
| - | ----- | ------ | ------- |
| 00 | [Scope, the Studio mapping, the shared engine host, and the ADR](phases/00-scope-and-adr/summary.md) | Complete (2026-12-03) | [summary](phases/00-scope-and-adr/summary.md) |
| 01 | ~~Engine host~~ — now the [engine-host feature](../engine-host/engine-host.feature.md), built first | Moved | |
| 02 | Run and results: Run on a statement, and the Log, Table and Raw views | Complete (2026-12-03), merged in #181 | [summary](phases/02-run-and-results/summary.md) |
| 03 | Schema: the type tree and the schema graph | Complete (2026-12-03), merged in #182 | [summary](phases/03-schema/summary.md) |
| 04 | Answer graph: the graph model, rendering, highlight, search | Complete (2026-12-03), merged in #184 | [summary](phases/04-answer-graph/summary.md) |
| 05 | Exploring: expansions, browse by type, thing detail, size bounds | Complete (2026-12-03), merged in #185 | [summary](phases/05-exploring/summary.md) |
| 06 | History, saved queries, export | Complete (2026-12-03), merged in #186 | [summary](phases/06-history-saved-export/summary.md) |
| 07 | Packaging, the e2e cases that need the finished package, docs | Complete (2026-12-03), merged in #187 | [summary](phases/07-packaging/summary.md) |

## Phase Intent

This is a forward plan. Each phase's checklist is written when that phase starts.

**00 — Scope and the ADR.** Answer the open questions. Re-check Studio against its current manual.
Check whether a role-type variable works in TypeQLite, and whether `node:sqlite` is in VS Code's
Electron Node. Choose the graph library and the webview stack.

**01 — Moved.** The engine host is its own feature, built first. This phase is kept so the
numbers below stay stable.

**02 — Run and results.** First, **the host answers with structure** (ADR-017 D4: a structured form of each cell beside `rows`, in `libs/session` and `apps/engine-host`, with the notebook's and debugger's tests unchanged as the proof it is additive). Then a **Run** command, a CodeLens and Ctrl+Enter on a statement in a `.tql`
file. A results panel with the Log, Table and Raw views. A transaction control in the status bar.

**03 — Schema.** A tree view of types in the sidebar. A schema graph from `schemaSnapshot()` with
declared edges only.

**04 — Answer graph.** The pure graph model. The Graph view: shapes by kind, roles labeled, zoom,
pan, drag, highlight a neighbourhood, search by iid, value or label.

**05 — Exploring.** Expand a node's relations, links or attributes, for this node or for every node
of its type, each as an iid-pinned query shown in the Log view. Browse instances by type. A detail
view of one thing. The size bound, with what was left undrawn reported.

**06 — History, saved queries and export.** Session history. Saved queries in workspace state.
Copy or download as JSON or CSV. PNG if the graph library makes it cheap.

**07 — Packaging.** The webview bundle in the `.vsix`. The e2e cases **that need the finished package**; every earlier phase has already added its own (see the Definition of done). The README and `AGENTS.md`.

## Deferred

Anything a phase defers is recorded here, not only in a commit message.

- **The Table's columns in the order of the `select`**, from Phase 02. The engine answers a row's variables in its own binding order
  (`select $e, $r, $x` came back `x, r, e`), and the explorer shows them as the host sends them: reading the `select` in the
  extension would define TypeQLite there (invariant 5), and changing the engine's order is a runtime change that the conformance
  run must approve. Trigger: a user is confused by the order, or the runtime's order is changed for another reason.
- **Flat or hierarchical schema tree, Find, and the schema as text**, from Phase 03. The tree is hierarchical and VS Code's own
  type-to-find searches it. Trigger: a user asks for the flat list or the text.
- **Keeping node positions across an expansion** (and an incremental `add` message), from Phase 05. The graph is laid out again when
  it grows. Trigger: users lose their place after loading from a node.

## Key Documents

- [TypeQLite Editor](../../editor/editor.feature.md) and
  [ADR-008](../../../architecture/adr-008-the-typeqlite-editor-is-a-langium-language-server-in-this-repository.md):
  the extension this builds on
- [TypeQLite Debugger](../debugger/debugger.feature.md): the other proposed feature that needs an
  engine host
- [ADR-003](../../../architecture/adr-003-typedblite-change-log-and-sync-as-a-port.md): the change
  log, for live refresh
- [ADR-004](../../../architecture/adr-004-typedblite-execution-diagnostics-as-a-returned-report.md):
  execution facts, which become the Log view
- [ADR-006](../../../architecture/adr-006-an-attribute-is-stored-once-per-type-and-value.md): why an
  attribute node is keyed by type and value
- [`libs/runtime/README.md`](../../../../libs/runtime/README.md): the `SqliteDatabase` interface, and
  WASM SQLite
- [TypeDB Studio manual](https://typedb.com/docs/manual/studio) and
  [repository](https://github.com/typedb/typedb-studio)
