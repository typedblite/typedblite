# TypeDBLite for VS Code

Language support for **TypeQLite**, the TypeQL 3.x dialect that [TypeDBLite](https://github.com/typedblite/typedblite)
speaks. The editor runs the same grammar and the same rules as the engine, so what it reports is what
the engine would say.

Files: `.typeqlite` and `.tql`.

## What it does

- **Diagnostics as you type.** Parse errors, and every rule the engine enforces at parse time:
  annotations a position does not admit, two `owns` of one attribute that disagree, reserved
  keywords, and more.
- **One workspace is one schema.** A type defined in any `.typeqlite` or `.tql` file in the workspace
  resolves from every other. That covers `sub`, `owns`, `plays`, and the roles a re-open adds.
- **Labels in queries resolve too.** `$p isa person`, `has name`, `(employee: $x)`, and `$p.name` in a
  `fetch` all point at their definition.
- **Navigation.** Go to definition, find references (schema references and query labels together),
  an outline, workspace symbols (Ctrl+T), and folding.
- **Hover.** A definition's source, its `#!` doc comment and `@doc("…")` text, and the files that
  re-open it.
- **Completion.** Types after `isa`, attributes after `has`, `owns` and `$p.`, and a relation's roles,
  inherited ones included, as role players and after `relation:`.
- **Rename.** A type or a role, from its definition, a reference, or a query label. Every schema
  reference and every query label is renamed with it.
- **Quick fixes.** Remove an annotation the position does not admit; keep either of two annotations
  that disagree; change an unknown label or an unresolved reference to the nearest defined name.
- **Formatting and semantic highlighting.** A label is colored by what it resolves to. Keywords are
  colored by kind (`define`, `entity`, `string` and `@key` each look different), with the same
  scopes as TypeDB's TypeQL extension, so your theme colors TypeQLite as it colors TypeQL.
- **TypeQLite in the Markdown editor.** Code fenced as `typeql`, `typeqlite` or `tql` is highlighted
  while you write the Markdown, not only in its preview.
- **TypeQLite in the Markdown preview.** Code blocks fenced as `typeql`, `typeqlite` or `tql` are
  highlighted as the editor would highlight them, in your color theme, and again when it changes. The
  blocks on one page are read together, so a schema in one block resolves the labels in the next.

## Unknown labels, and why they are only warnings

In TypeDB the schema lives in the database, not beside the query. So:

- In a workspace that defines **no** types, a query's labels are never reported as unknown. They are
  colored by position.
- In a workspace that defines **some**, a label it does not define is a warning
  (`typedblite.unknown-label`), never an error, because the database may still know it.

The engine never sees this warning. It is produced by the editor alone.

## Limits

- **One workspace is one schema.** If two independent schemas in one workspace define the same label,
  a reference resolves to the definition in its own file first, and otherwise to whichever is found
  first.
- **Running statements has no UI here yet.** The extension carries the engine host and starts it for features built
  on it (see [The engine host](#the-engine-host)); the graph explorer, debugger and notebook are those features.
- **The Markdown preview reads your theme's files**, because VS Code offers no other way to get a
  theme's token colors. In a remote window (WSL, SSH, a container) the themes stay in your local
  VS Code, out of this extension's reach. Install the **TypeQLite Theme Bridge** there too (below),
  or the preview shows TypeQLite in its own colors. A theme whose colors are in a `.tmTheme` file gets the preview's own
  colors instead. On GitHub, TypeQLite code blocks are plain: GitHub has no TypeQL grammar, and allows
  no colors of a page's own.

## Notebooks

A **TypeQLite notebook** is a Markdown file: each fenced `typeql` block is a code cell, and the text between them is
a Markdown cell ([ADR-012](https://github.com/typedblite/typedblite/blob/main/docs/architecture/adr-012-the-notebook-is-a-markdown-file-run-on-the-engine-host.md)).

- **`*.tql.md`** opens as a notebook. **Any other `.md` file** stays a Markdown file, and opens as a notebook only
  when you choose **Open With… → TypeQLite Notebook (any Markdown file)**, so the guides open and read as notebooks
  without being renamed.
- **Opening and saving changes nothing.** The file is written back byte for byte unless you edit a cell, and an edit
  changes only that cell's lines, so a notebook diffs like prose. **Outputs are never saved**, and running a cell does
  not mark the notebook changed.
- A fence is a cell only at the top level of the document. A `typeql` fence inside another fenced block, a block
  quote or a list item is text.
- A cell whose text contains a line of three backticks is written inside a longer fence, so it reads back whole.

### Language features in cells

Diagnostics, completion, hover, go to definition, rename and quick fixes work in a notebook's code cells as they do in a
`.tql` file, **across the cells of one notebook**: a schema defined in one cell resolves in the next. **A notebook is a
schema of its own.** A cell sees its own notebook's cells and nothing else, so two notebooks may define the same label,
and a notebook and the workspace's `.tql` files do not see each other.

### Choosing a store

A notebook runs in **memory** until you choose a file: **"Choose the Notebook's Store…"** (the status bar's store item, or the
notebook toolbar's **…** menu). Open an existing store file or create one, and then say **when a write becomes permanent**:

- **Hold changes until I commit** (listed first, the safer one): nothing is permanent until you choose Commit. Commit and
  Rollback appear on the toolbar while a notebook holds changes, and the next changes are held in turn. A commit the engine
  refuses is rolled back, with its reason. Closing the notebook without committing makes nothing permanent.
- **Commit each statement**: every successful statement is permanent at once.

The status bar shows which file and which mode. **The choice is never saved in the notebook and never remembered**, so a
notebook someone sends you runs in your memory, not on a path from their machine, and saving a notebook never touches a
store. Switching asks first, because it ends the current session.

### Exporting

"Export the Notebook as a TypeQLite Script…" writes the code cells, one blank line apart, as a `.tql` file. "Export the
Notebook as Markdown…" writes the prose and every code cell as a fenced `typeql` block. Both are of the notebook as it is in the
editor, edits included, and neither has outputs.

### Running cells

Run a cell, or use VS Code's own **Run All**, **Run Above** and **Run Below**. Each notebook has **one store, in
memory**, kept from cell to cell: a schema defined in one cell is there for the next. The cells are run by the
[engine host](#the-engine-host), which splits a cell into statements and runs them in order.

- **Answers** are a table for rows, JSON for a `fetch`, and the engine's own execution facts ("Wrote 1 thing(s)…").
  A table shows the first **1,000** rows (`typedblite.notebook.maxRows`) and says how many it did not show.
- **A refusal is the engine's own message**, on the cell that was refused, with its line and column. It ends the run: later
  cells are not started, and the statements of the cell that ran before it **stay committed**.
- **Restart** (the notebook toolbar, or "TypeQLite: Restart the Notebook's Store") closes the store and opens a fresh,
  empty one. If the engine host itself was restarted, the next cell says so and starts a new, empty store.
- Nothing is saved: outputs are not written to the file, and running a cell does not mark the notebook changed.

## Debugging

Run a `.tql` or `.typeqlite` file under the debugger, and watch where its rows go
([ADR-014](https://github.com/typedblite/typedblite/blob/main/docs/architecture/adr-014-the-debugger-replays-a-recording-of-each-statement-from-the-engine-host.md)).
Press **F5** in a TypeQLite file with no `launch.json`, or add a **TypeQLite** configuration:

```jsonc
{
  "type": "typeqlite",
  "request": "launch",
  "name": "Debug TypeQLite",
  "program": "${workspaceFolder}/queries.tql",
  "cwd": "${workspaceFolder}",
  "schema": ["schema.tql"], // define statements, run first
  "seed": ["seed.tql"],     // data, run next
  "stopOnEntry": true
}
```

- **Nothing you keep is ever opened.** Every session runs in a fresh **in-memory** store: the `schema` files, then the
  `seed` files, then the program, statement by statement. Its writes, commits included, vanish when the session ends.
- **Each statement is recorded as it runs**, then stepped through: the call stack is the statement, its stage, the
  step of its `match`, and any function or `fetch` sub-query inside. **Step into** a `match` to go one step at a time
  **in the order the engine runs them, which is not always the order of the lines**: a step's every line is
  highlighted, and a breakpoint on any of them stops there.
- **Variables** at a stage or step: its **Rows** (paged; open a row for its bindings, a thing for its attributes as they
  were at that point), its counts, each `let` and comparison with how many rows it **dropped**, and the rows each
  incoming row gave.
- **Breakpoints:** on a line; with a **condition** on the counts (`rowsOut == 0`, `rowsIn > 0 && rowsOut == 0`); and two
  exception breakpoints: **On refusal** (on by default; stops where TypeQLite refused, with its code) and **When a step
  empties** (stops where the rows ran out). A breakpoint on a line inside a statement is checked when that statement
  runs.
- **Step back** and **Reverse Continue** move through what was recorded; nothing runs twice. **Run Without Debugging**
  runs the file and prints its answers.
- Answers and facts are printed to the Debug Console. A refusal ends the program after you continue from it, as
  `typedblite --file` does.

Not yet: evaluating expressions in the Debug Console, changing a value, and debugging against a store on disk.

## The engine host

The extension ships the TypeDBLite **engine host**, a separate process that runs TypeQLite statements in sessions
([ADR-011](https://github.com/typedblite/typedblite/blob/main/docs/architecture/adr-011-the-workbench-runs-typeqlite-in-a-separate-engine-host-process.md)). It
is a bundle inside the `.vsix` (`out/host/sidecar.cjs`), and the extension **never imports it**: it runs it with a
`node` and sends it operations over the sidecar (JSON lines on stdio).

- **It starts on the first request**, not when a `.tql` file opens, so using the editor costs nothing. The notebook and
  the debugger use the same host process, each with sessions of its own.
- **It needs Node 22.16 or newer**, which has `node:sqlite`. The extension uses the `node` on PATH, or the path in
  the **`typedblite.host.node`** setting (a machine setting: a repository cannot choose what runs). It asks that
  `node` before using it, and says what is wrong if it is missing, too old, or has no `node:sqlite`.
- **Other extensions and features use it** through the command `typedblite.host.request`
  (`executeCommand('typedblite.host.request', 'session.open', { schema })`, which answers the host's envelope), or
  through the extension's exported API (`host.call(operation, input)`, which answers the data and throws a
  `HostRequestError` carrying the host's `code`).
- **Its sessions live in its process.** If the process dies, the next request starts a new one, and a session id from
  before answers `SESSION_NOT_FOUND`: reopen it. Changing `typedblite.host.node` ends the running host.

The operations are the host's: see [its README](https://github.com/typedblite/typedblite/blob/main/apps/engine-host/README.md).

## The explorer: run a statement, read its answer

Open a store, put the cursor in a statement in a `.tql` file and press **Ctrl+Enter** (Cmd+Enter on a Mac), or click the **Run** lens
above it. The answer opens in a panel beside the editor as **Log** (the statement, then the engine's own account of the run, and
a refusal's reason), **Table** (a row for each answer, a thing as its type and iid, an attribute as its value) and **Raw** (the
host's answer as JSON). The Graph view comes later.

- **Explorer: Open a Store…** offers a store in memory with the workspace's schema (every `.typeqlite` file in the workspace,
  applied in an order that works), one in memory and empty (define the schema from a `.tql` file), or a SQLite file.
- **Nothing is written unless you chose to write.** A store is opened only by your choice. In **auto** mode each statement is its
  own transaction, so a write is permanent, and the status bar says `auto`. **Begin** opens a transaction (`manual`): a write inside it
  marks the status bar `manual*`, and is gone after **Rollback** and permanent after **Commit**. A read never opens a transaction.
- **The Table shows up to 100 rows** (`typedblite.explorer.rowLimit`, 1 to 100,000) and says how many it did not show.
- **Columns follow the order the engine answers them**, which is not always the order of the `select`.
- It runs on the engine host (above), one session for the explorer's store.
- **The answer, as a graph.** The results panel has a **Graph** tab beside Log, Table and Raw: each entity (rounded rectangle),
  relation (diamond) and attribute (ellipse) the answer holds is one node, however many rows it is in. Zoom, pan and drag. Click a
  node to highlight what it is joined to; the search box finds nodes by iid, value, type or label. **An edge is drawn only where a row
  of the answer says it**: a relation, a role and its players in one row (`links ($r: $x)`) give `links` edges labelled with the
  role, and one thing with its attributes in a row gives `has` edges. With two things in a row the answer does not say who owns an
  attribute, so none is drawn. At most `typedblite.explorer.nodeLimit` nodes (500) are drawn, and the Log says how many were not.
- **Exploring from a node.** Right-click a node in the Graph to load more: its attributes, the relations it plays in, a relation's
  players (**links**), each for that node or for every node of its type. Double-click a node for its detail (what it owns, the
  relations it plays in with its role, a relation's players) beside the graph. Every expansion is a read, takes at most
  `typedblite.explorer.rowLimit` rows and says in the Log when more exist, and the Log shows the exact statement it ran, which you
  can copy. **Explorer: Browse the Instances of a Type…**, or the search icon on a type in the schema tree, runs
  `match $x isa <type>; select $x; limit N;` like any statement.
- **History, saved queries and export.** **Explorer: Run Again from History…** lists what you ran or browsed this session, newest
  first (100 at most, kept until the window closes; an expansion is not an entry), and runs the one you pick. **Explorer: Save the
  Statement as a Query…** keeps the statement at the cursor (or the last one run) under a name for this workspace (up to 200, names
  up to 80 characters; asks before replacing a name in use); **Run a Saved Query…** and **Delete a Saved Query…** use them. Neither
  ever runs anything you did not pick. **Export…** (the button on the results panel, or **Explorer: Export the Results…**) writes the
  Table as CSV or JSON, the Graph as JSON, or the Graph as a PNG, to a file you choose; nothing is sent anywhere. An export holds the
  rows the Table shows (and says how many it left out), and values are written as the store holds them, so a spreadsheet that
  evaluates a cell beginning with `=` will evaluate it.
- **The schema, as a tree and a graph.** While a store is open, *TypeDBLite Schema* appears in the Explorer sidebar: entities,
  relations and attributes, a subtype under its parent, and under each type what it **declares** (`owns`, `relates`, `plays`).
  **Show the Schema Graph** draws the same facts with Cytoscape.js. Only declared edges are drawn; a subtype's inherited `owns`
  is not. The schema is read when you open a store and when you press **Refresh**, never by itself: after a `define` (or a
  Rollback that undoes one) the view says *out of date: refresh*.

## Doc-Graph: open a store

**TypeDBLite: Doc-Graph: Open a Store** reads the documentation graph of a data store: the first workspace folder that is a project
(it has a project marker, which the data store itself checks), or a directory you choose with **Doc-Graph: Choose Another
Project…**. It opens a panel that draws the graph (a node per document coloured by its `kind`, an edge per link with its label); the status
bar says what it read, for example `$(type-hierarchy) my-project · 130 documents`, and clicking it reads the store again. The view
refreshes only when asked.

- **It only reads.** It calls the data store's queries (`document.list`, `graph.list`, `graph.node.list`, `graph.edge.list`) and
  never a command, so it adds nothing to the store. A directory with no marker is not made a project by looking at it: you are
  offered **Create project**, and it is created only if you choose it.
- **A store with no documents** says so and offers **Ingest documentation** (above). It does not run the ingest itself.
- **At most `typedblite.docGraph.nodeLimit` nodes** (500) are read, the first by id, and the status bar's tooltip says how many were
  not. An edge is kept only when both of its nodes were read.
- It reads the graph named *Documentation*, which the ingest writes; a store with documents and no such graph says so.
- **Filter.** The sidebar lists every facet the documents carry (`kind`, `status`, `tags`, and any other) with its values and counts.
  A document stays when, for each facet you chose, it has any of the chosen values.
- **Search.** The search box runs the store's content search (`document.search`) and highlights the matches that the filter keeps. Text
  the store refuses (such as `~`) is reported with its reason.
- **Detail.** Click a node to see its facets and its neighbours, in and out, with each edge's label; click a neighbour to follow it.
- **Other graphs.** With no graph named *Documentation* the explorer reads the first graph in the store, and when the store holds two or more a
  picker lists them. A node with no `kind`, and an edge label it has not seen, are drawn as they are, in a neutral colour. Above 500 nodes the
  layout is `breadthfirst` instead of the force layout, which takes seconds at that size. The most nodes read is `typedblite.docGraph.nodeLimit` (up to 5,000).
- **Open file.** The detail's button opens the document's file in the editor. A path that is absolute or climbs out of the project is
  refused, and a file that is gone says so.

## Ingest Documentation

**TypeDBLite: Ingest Documentation** reads a folder of Markdown into the project's document store and documentation graph, with
the data store's `documentation.ingest` operation, and shows what it did. It is on the Command Palette and on the Explorer's
right-click menu for a folder and for a `.md` file.

- **From the palette** it ingests the workspace's `docs/` when there is one, and asks for a folder when there is not. **From the
  Explorer** it ingests exactly what you clicked.
- **The project** is the workspace folder that holds the path, and it needs `.data/project.json`. A folder without one gets an
  error with a **Create project** button, which runs `data-store init` there.
- **The report** is a one-line notification (files read, added, updated, unchanged, retired) with **Show report**, which opens the
  *TypeDBLite documentation* output channel: the graph's counts, then what was not stored, malformed front matter, unknown kinds,
  references that did not resolve, and last the links to no known document, each with file and line. The notification warns for
  the first kinds of problem and only *counts* links to no known document: a link to a file outside `docs/` and one to a file that
  is gone read the same, and the first kind is most of them.
- **It runs the data store as a second process** (`--sidecar --root <project>`), one per project, started on the first ingest, with
  the same `node` as the engine host (`typedblite.host.node`). The extension never imports it.
- **`typedblite.dataStore.path`** names a `data-store` binary to run instead of the one bundled in the extension (`out/data-store/main.mjs`): the path of an `out/main.js` from a checkout.

## Install

The extension is published on [Open VSX](https://open-vsx.org/extension/typedblite/typedblite-workbench). An editor that
installs from Open VSX, such as VSCodium, finds it by searching for **TypeDBLite**. In VS Code itself, download the
`.vsix` from that page and run **Extensions: Install from VSIX…**.

To build and package it instead, from the repository root:

```bash
npm install
npm exec nx -- run typeqlite-vscode:package
code --install-extension apps/vscode/dist/typedblite-workbench-0.3.2.vsix
```

`package` also builds `apps/vscode/dist/typeqlite-theme-0.3.2.vsix`, the **TypeQLite Theme Bridge**.
You need it only in remote windows, and it belongs in the **local** VS Code: run the `code` command
of your local VS Code, not the one in the remote terminal. See
[its README](https://github.com/typedblite/typedblite/blob/main/apps/vscode/theme-bridge/README.md).

## Develop

- **F5, "Run TypeQLite Editor"**, opens a second VS Code window with the extension loaded from
  source.
- **"Attach to TypeQLite Language Server"** attaches a debugger to its server, which listens on port
  6009.
- `npm exec nx -- run typeqlite-vscode:test` runs the manifest check, drives the bundled server
  over stdio, and tests the Markdown preview's theme rules and painting.
- `npm exec nx -- run typeqlite-vscode:e2e` packages the extension, installs the `.vsix` into a
  downloaded VS Code, and runs the editor cases there. It needs a display; on a headless machine, use
  `xvfb-run`. The VS Code is pinned (`VSCODE_VERSION` in `e2e/run.ts`); `TYPEQLITE_E2E_VSCODE` tries another for one run.

The architecture is ADR-008 in this repository, and ADR-010 for the Markdown preview:
`docs/architecture/`.

## License

[Mozilla Public License 2.0](https://mozilla.org/MPL/2.0/). The packaged extension includes the
license text.
