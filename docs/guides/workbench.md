# The TypeDBLite Workbench

The **TypeDBLite Workbench** is the VS Code extension for TypeQLite, the TypeQL 3.x dialect TypeDBLite speaks. It is an editor, a notebook, a debugger, a graph explorer for a store and a graph explorer for a project's documentation, in one extension (`typedblite-workbench`). This guide says what each part does and, for every part, how to reach it.

The extension's own page is [its README](../../apps/vscode/README.md), which is what the marketplace shows. This guide is the longer one: what to do, in what order, and what to expect.

## What is in it

| Part | What you do with it | Needs the engine host |
| --- | --- | --- |
| [The editor](#the-editor) | Write `.tql` and `.typeqlite` files with diagnostics, navigation, completion, rename and quick fixes | No |
| [Notebooks](#notebooks) | Run a Markdown file's `typeql` blocks as cells and see each answer under its cell | Yes |
| [The debugger](#the-debugger) | Step through a file's statements, stages and `match` steps and break where the rows run out | Yes |
| [The explorer](#the-explorer-run-a-statement-read-its-answer) | Open a store, run a statement, read the answer as a log, table, raw JSON or graph; browse the schema | Yes |
| [Doc-Graph](#doc-graph) | Draw a project's documentation graph, filter it and search it | No (it reads a data store) |
| [Ingest Documentation](#ingest-documentation) | Read a folder of Markdown into the project's document store and graph | No (it runs a data store) |
| [Markdown](#typeqlite-in-markdown) | Highlight `typeql` fences in the Markdown editor and its preview | No |

**The engine host** is a separate process the extension ships and starts on the first request that needs it, so opening an editor costs nothing. It needs **Node 22.16 or newer** ([Requirements](#requirements)).

## Where to find everything

Almost nothing here has a toolbar of its own. Use this table first; each row is described in a section below.

| To… | Do this |
| --- | --- |
| Run the statement at the cursor | Open a store, then **Ctrl+Enter** (**Cmd+Enter** on a Mac) in a `.tql` file, or click the **▶ Run** lens above a statement |
| Run only part of a file | Select the text, then Ctrl+Enter: a selection is run instead of the statement at the cursor |
| Open a store | Command Palette → **TypeDBLite: Explorer: Open a Store…** |
| Begin, commit or roll back | Click the **store item in the status bar** (left side, `$(database) in memory · auto`), or use the palette commands |
| See the schema | **TypeDBLite Schema** in the Explorer sidebar, visible while a store is open |
| Draw the schema | The graph icon on the *TypeDBLite Schema* view's title bar, or **Explorer: Show the Schema Graph** |
| List the instances of a type | The search icon beside a type in the schema tree, or **Explorer: Browse the Instances of a Type…** |
| Load more around a node | **Right-click** a node in the Graph tab; **double-click** it for its detail |
| Run something again | **Explorer: Run Again from History…** |
| Keep or reuse a statement | **Explorer: Save the Statement as a Query…**, **Run a Saved Query…**, **Delete a Saved Query…** |
| Save an answer to a file | The **Export…** button on the results panel, or **Explorer: Export the Results…** |
| Open a notebook | Open a `*.tql.md` file. For any other `.md` file: **Open With…** → *TypeQLite Notebook (any Markdown file)* |
| Pick a notebook's store | The **store item in the status bar** while a notebook is active, or **Choose the Notebook's Store…** on the notebook toolbar |
| Commit or roll back a notebook | **Commit** and **Roll Back** on the notebook toolbar; they appear only while it holds changes |
| Export a notebook | Palette, with a notebook active → **TypeQLite: Export the Notebook as a TypeQLite Script…** or **…as Markdown…** |
| Debug a file | **F5** in a `.tql` or `.typeqlite` file, or a `typeqlite` entry in `launch.json` |
| Open the doc graph | Command Palette → **TypeDBLite: Doc-Graph: Open a Store**; click the status-bar item to read again |
| Ingest documentation | Command Palette → **TypeDBLite: Ingest Documentation**, or right-click a folder or `.md` file in the Explorer |

Every command is in the Command Palette (**Ctrl+Shift+P**) under the category **TypeDBLite** or **TypeQLite**, except the few that exist for the extension's own panels ([Commands](#commands)).

## A quick look

Each walkthrough steps through one feature, with a caption on every frame saying how it is reached. They are **slideshows of screenshots**, a frame every few seconds, not recordings of a live session; every frame is also a still, shown with its section below.

![Explorer walkthrough: open a store, run a statement, read the Log, Table and Graph, then the schema tree, the schema graph and the transaction controls.](images/workbench/explorer-walkthrough.gif)

![Notebook walkthrough: open a .tql.md file, then run it and read each answer under its cell.](images/workbench/notebook-walkthrough.gif)

![Documentation walkthrough: ingest a folder of Markdown, open Doc-Graph, then select a document to see its facets and neighbours.](images/workbench/doc-graph-walkthrough.gif)

## Requirements

- **VS Code 1.91 or newer**, or an editor that installs from Open VSX, such as VSCodium.
- **Node 22.16 or newer** for everything that runs a statement (notebooks, the debugger, the explorer). It has `node:sqlite`, which the engine uses. The extension uses the `node` on your PATH, or the one named by the **`typedblite.host.node`** setting. It asks that `node` before using it and says what is wrong if it is missing, too old, or has no `node:sqlite`. The editor and the Markdown highlighting need no Node of yours.
- Doc-Graph and Ingest Documentation run the **data store**, which the extension bundles. The same `node` runs it.

## Install

The extension is on [Open VSX](https://open-vsx.org/extension/typedblite/typedblite-workbench). In VSCodium and other editors that use Open VSX, search for **TypeDBLite**. In VS Code itself, download the `.vsix` from that page and run **Extensions: Install from VSIX…**.

To build it from a checkout instead, from the repository root:

```bash
npm install
npm exec nx -- run typeqlite-vscode:package
code --install-extension apps/vscode/dist/typedblite-workbench-*.vsix
```

`package` also builds the **TypeQLite Theme Bridge**, which you need only for the Markdown preview in a remote window ([below](#typeqlite-in-markdown)).

> **Which release has what.** The editor, notebooks and the debugger are in the published 0.3.x releases. The explorer, Doc-Graph and Ingest Documentation are in the extension's [changelog](../../apps/vscode/CHANGELOG.md) under *Unreleased*: they are in a build from `main`, and in the next published version.

## The editor

Files are `.typeqlite` and `.tql`. The editor runs the same grammar and the same rules as the engine, so what it reports is what the engine would say. Nothing here needs the engine host.

![Problems panel listing a parse error and an unknown-label warning, with the same errors underlined in the editor.](images/workbench/editor-diagnostics.png)

_Diagnostics: a parse error, and a label the workspace does not define, in the Problems panel and in the editor. Open the panel with **View → Problems**._

- **Diagnostics as you type.** Parse errors, and every rule the engine enforces at parse time: annotations a position does not admit, two `owns` of one attribute that disagree, reserved keywords, and more.
- **One workspace is one schema.** A type defined in any `.typeqlite` or `.tql` file of the workspace resolves from every other, including `sub`, `owns`, `plays` and the roles a re-open adds. If two independent schemas in one workspace define the same label, a reference resolves to the definition in its own file first, and otherwise to whichever is found first. Put independent schemas in separate workspaces, or in notebooks, which are a schema each.
- **Labels in queries resolve too.** `$p isa person`, `has name`, `(employee: $x)` and `$p.name` in a `fetch` point at their definition.
- **Navigation.** Go to Definition (F12), Find All References (Shift+F12, schema references and query labels together), the Outline, workspace symbols (**Ctrl+T**) and folding.
- **Hover.** A definition's source, its `#!` doc comment, its `@doc("…")` text, and the files that re-open it.
- **Completion.** Types after `isa`; attributes after `has`, `owns` and `$p.`; a relation's roles, inherited ones included, as role players and after `relation:`.
- **Rename (F2).** A type or a role, from its definition, a reference or a query label. Every schema reference and every query label is renamed with it.
- **Quick fixes (Ctrl+.).** Remove an annotation the position does not admit; keep either of two annotations that disagree; change an unknown label or unresolved reference to the nearest defined name.
- **Formatting and semantic highlighting.** A label is coloured by what it resolves to. Keywords are coloured by kind (`define`, `entity`, `string` and `@key` look different), with the same scopes as TypeDB's TypeQL extension, so your theme colours TypeQLite as it colours TypeQL.


![Hover over a type label in a query, showing its definition.](images/workbench/editor-hover.png)

_Hover (or **Ctrl+K Ctrl+I**) over a label shows its definition._


![Completion list offering the schema types after isa.](images/workbench/editor-completion.png)

_Completion (**Ctrl+Space**) after `isa` offers the workspace's types._

### Unknown labels are only warnings

In TypeDB the schema lives in the database, not beside the query, so the editor cannot know every label:

- In a workspace that defines **no** types, a query's labels are never reported as unknown. They are coloured by position.
- In a workspace that defines **some**, a label it does not define is a **warning** (`typedblite.unknown-label`), never an error, because the database may still know it.

The engine never sees this warning; the editor alone produces it.

## The explorer: run a statement, read its answer

The explorer runs a statement against a store and shows the answer. It is the nearest thing here to TypeDB Studio.

### 1. Open a store

Command Palette → **TypeDBLite: Explorer: Open a Store…**. Three choices:

- **In memory, with the workspace's schema.** Applies every `.typeqlite` file in the workspace, in an order that works, to a store that is gone when it closes.
- **In memory, empty.** Define the schema yourself from a `.tql` file.
- **A store file…** Open a SQLite file.

Only your choice opens a store. Nothing is written to disk unless you chose a file. The status bar then shows the store and its transaction mode, for example `in memory · auto`.

![A TypeQLite file with Run lenses above each statement, and the status bar showing an in-memory store in auto mode.](images/workbench/explorer-store-opened.png)

_The status bar item (bottom left) shows the store and its mode; each statement has a **▶ Run** lens above it._

### 2. Run a statement

Put the cursor in a statement in a `.tql` file and press **Ctrl+Enter** (**Cmd+Enter**), or click the **▶ Run** lens above it. A selection runs instead of the statement at the cursor. The lens and the shortcut are on TypeQLite files only.

The answer opens in a panel beside the editor:

| Tab | Shows |
| --- | --- |
| **Log** | The statement, the engine's own account of the run, and a refusal's reason |
| **Table** | A row for each answer. A thing is its type and iid; an attribute is its value |
| **Raw** | The host's answer as JSON |
| **Graph** | Every entity, relation and attribute in the answer as a node |

The Table shows up to **100 rows** (`typedblite.explorer.rowLimit`, 1 to 100,000) and says how many it did not show. Its columns follow the order the engine answers them, which is not always the order of your `select`.

![The results panel on its Log tab, showing the statement and the engine's account of the run.](images/workbench/explorer-log.png)

_The **Log** tab: the statement, then the engine's own account of the run._

![The results panel on its Table tab, showing one row with the name Ada Lovelace.](images/workbench/explorer-table.png)

_The **Table** tab: a row for each answer._

### 3. Transactions

The status bar says which mode the store is in:

| Status bar | Meaning |
| --- | --- |
| `auto` | Each statement is its own transaction. A write is permanent. |
| `manual` | A transaction is open. Commit or roll back. |
| `manual*` | A transaction holds a write that is not yet permanent. |

**Begin** opens a transaction. A write inside it shows as `manual*`, is gone after **Rollback** and permanent after **Commit**. A read never opens a transaction. Click the status-bar item for Begin, Commit, Rollback and **Close the store**, or use the **Explorer: Begin / Commit / Rollback** commands.

![The status bar reading in memory, manual, after a transaction was begun.](images/workbench/explorer-transaction.png)

_After **Begin**, the status bar reads `manual`._

### 4. The answer as a graph

The **Graph** tab draws each entity (rounded rectangle), relation (diamond) and attribute (ellipse) once, however many rows hold it. Zoom, pan and drag. Click a node to highlight what it is joined to. The search box finds nodes by iid, value, type or label.

**An edge is drawn only where a row of the answer says it.** A relation, a role and its player in one row (`links ($r: $x)`) give a `links` edge labelled with the role; one thing with its attributes in a row gives `has` edges. With two things in one row the answer does not say who owns an attribute, so no edge is drawn. To get edges, select the relation and its players together. At most `typedblite.explorer.nodeLimit` nodes (500) are drawn; the Log says how many were not.

![The results panel on its Graph tab: a relation diamond joined to an employee and a company by edges labelled with their roles.](images/workbench/explorer-graph.png)

_The **Graph** tab for `match $r isa employment, links ($role: $p); select $r, $role, $p;`: the relation, its two players, and the roles on the edges._

### 5. Explore from a node

- **Right-click a node** to load more: its attributes, the relations it plays in, or a relation's players (**links**), each for that node or for every node of its type.
- **Double-click a node** for its detail beside the graph: what it owns, the relations it plays in with its role, a relation's players.
- Every expansion is a **read with a limit** (`typedblite.explorer.rowLimit` rows), says in the Log when more exist, and shows the exact statement it ran, which you can copy.
- **Explorer: Browse the Instances of a Type…**, or the search icon on a type in the schema tree, runs `match $x isa <type>; select $x; limit N;` like any statement.

### 6. History, saved queries and export

- **Explorer: Run Again from History…** lists what you ran or browsed this session, newest first (100 at most, kept until the window closes; an expansion is not an entry), and runs the one you pick.
- **Explorer: Save the Statement as a Query…** keeps the statement at the cursor, or the last one run, under a name for this workspace: up to 200 queries, names up to 80 characters, and it asks before replacing a name in use. **Run a Saved Query…** and **Delete a Saved Query…** use them. Neither runs anything you did not pick.
- **Export…** (the button on the results panel, or **Explorer: Export the Results…**) writes the Table as **CSV** or **JSON**, the Graph as **JSON**, or the Graph as a **PNG**, to a file you choose. Nothing is sent anywhere. An export holds the rows the Table shows and says how many it left out. Values are written as the store holds them, so a spreadsheet that evaluates a cell starting with `=` will evaluate it.

### 7. The schema, as a tree and a graph

While a store is open, **TypeDBLite Schema** appears in the Explorer sidebar: entities, relations and attributes, a subtype under its parent, and under each type what it **declares** (`owns`, `relates`, `plays`). **Show the Schema Graph** draws the same facts with Cytoscape.js. Only declared edges are drawn; a subtype's inherited `owns` is not.

The schema is read when you open a store and when you press **Refresh**, never by itself. After a `define` (or a rollback that undoes one) the view says *out of date: refresh*.

![The TypeDBLite Schema view in the Explorer sidebar, with its refresh and graph icons.](images/workbench/explorer-schema-tree.png)

_The tree, in the Explorer sidebar. Its title bar has the refresh and graph icons._

![The schema graph: entities, a relation and attributes joined by sub, owns, relates and plays edges.](images/workbench/explorer-schema-graph.png)

_The schema graph._

## Notebooks

A **TypeQLite notebook** is a Markdown file: each fenced `typeql` block is a code cell, and the text between them is a Markdown cell ([ADR-012](../architecture/adr-012-the-notebook-is-a-markdown-file-run-on-the-engine-host.md)). This repository's [five-minute tour](five-minute-tour.tql.md) is one.

**Open one.** `*.tql.md` opens as a notebook. Any other `.md` file stays a Markdown file until you choose **Open With… → TypeQLite Notebook (any Markdown file)**, so existing guides open as notebooks without being renamed.

![A TypeQLite notebook: a Markdown heading and a code cell, with Restart and Choose Store buttons on the toolbar and the store item in the status bar.](images/workbench/notebook-open.png)

_The toolbar has **Restart the Notebook's Store** and **Choose the Notebook's Store…**; the status bar says which store the notebook runs in._

**Run it.** Run a cell, or use VS Code's **Run All**, **Run Above** and **Run Below**. Each notebook has one store, kept from cell to cell, so a schema defined in one cell is there for the next. The engine host splits a cell into statements and runs them in order.

- **Answers** are a table for rows, JSON for a `fetch`, and the engine's own execution facts ("Wrote 1 thing(s)…"). A table shows the first **1,000** rows (`typedblite.notebook.maxRows`) and says how many it did not show.
- **A refusal is the engine's own message**, on the cell that was refused, with its line and column. It ends the run: later cells are not started, and the statements of that cell that ran before the refusal **stay committed**.
- **Restart** (toolbar, or *TypeQLite: Restart the Notebook's Store*) closes the store and opens a fresh, empty one. If the engine host itself was restarted, the next cell says so and starts a new, empty store.

![A notebook after Run All: each cell shows a tick and its answer underneath.](images/workbench/notebook-run.png)

_After **Run All**: each cell's answer sits under it._

**The file is yours.** Opening and saving change nothing: the file is written back byte for byte unless you edit a cell, and an edit changes only that cell's lines, so a notebook diffs like prose. **Outputs are never saved**, and running a cell does not mark the notebook changed. A fence is a cell only at the top level of the document; a `typeql` fence inside another fence, a block quote or a list item is text.

**Language features work in cells**, across the cells of one notebook: diagnostics, completion, hover, go to definition, rename and quick fixes. **A notebook is a schema of its own.** A cell sees its own notebook's cells and nothing else, so two notebooks may define the same label, and a notebook and the workspace's `.tql` files do not see each other.

### Choose a store

A notebook runs in **memory** until you choose a file. Click the store item in the status bar, or **Choose the Notebook's Store…** on the toolbar, then open an existing store file, create one, or use memory. For a file you also choose **when a write becomes permanent**:

- **Hold changes until I commit** (listed first, the safer one): nothing is permanent until you choose Commit. **Commit** and **Roll Back** appear on the toolbar while the notebook holds changes. A commit the engine refuses is rolled back, with its reason. Closing the notebook without committing makes nothing permanent.
- **Commit each statement**: every successful statement is permanent at once.

The status bar shows which file and which mode. **The choice is never saved in the notebook and never remembered**, so a notebook someone sends you runs in your memory, not on a path from their machine, and saving a notebook never touches a store. Switching asks first, because it ends the current session.

### Export

*Export the Notebook as a TypeQLite Script…* writes the code cells, one blank line apart, as a `.tql` file. *Export the Notebook as Markdown…* writes the prose and every code cell as a fenced `typeql` block. Both export the notebook as it is in the editor, edits included, and neither has outputs.

## The debugger

Run a `.tql` or `.typeqlite` file under the debugger and watch where its rows go ([ADR-014](../architecture/adr-014-the-debugger-replays-a-recording-of-each-statement-from-the-engine-host.md)). Press **F5** in a TypeQLite file with no `launch.json`, or add a **TypeQLite** configuration:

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

- **Nothing you keep is ever opened.** Every session runs in a fresh **in-memory** store: the `schema` files, then the `seed` files, then the program, statement by statement. Its writes, commits included, vanish when the session ends. There is no way to debug against a store on disk.
- **Each statement is recorded as it runs**, then stepped through. The call stack is the statement, its stage, the step of its `match`, and any function or `fetch` sub-query inside. **Step Into** a `match` to go one step at a time, **in the order the engine runs them, which is not always the order of the lines**. A step's every line is highlighted and a breakpoint on any of them stops there.
- **Variables** at a stage or step: its **Rows** (paged; open a row for its bindings, a thing for its attributes as they were at that point), its counts, each `let` and comparison with how many rows it **dropped**, and the rows each incoming row gave.
- **Breakpoints.** On a line; with a **condition** on the counts (`rowsOut == 0`, `rowsIn > 0 && rowsOut == 0`); and two exception breakpoints: **On refusal** (on by default; stops where TypeQLite refused, with its code) and **When a step empties** (stops where the rows ran out). A breakpoint on a line inside a statement is checked when that statement runs.
- **Step Back** and **Reverse Continue** move through what was recorded; nothing runs twice. **Run Without Debugging** (Ctrl+F5) runs the file and prints its answers.
- Answers and facts are printed to the **Debug Console**. A refusal ends the program after you continue from it, as `typedblite --file` does.

Not yet: evaluating expressions in the Debug Console, and changing a value.

**Finding a query that returns nothing** is what the debugger is best at: set the exception breakpoint **When a step empties**, run, and it stops on the `match` step whose rows ran out.

![The debugger paused on a match statement: the call stack, the Variables view, the breakpoints and the Debug Console showing earlier answers.](images/workbench/debugger-stopped.png)

_Paused on a `match`. The call stack shows the statement and its step; **Variables** has its Rows, Stage and Scope; the Debug Console has the answers so far._

## Doc-Graph

Doc-Graph draws a project's **documentation graph**: a node per document, coloured by its `kind`, and an edge per link, labelled. It reads a data store; the [ingest](#ingest-documentation) is what puts the documents there ([ADR-018](../architecture/adr-018-the-doc-graph-explorer-is-its-own-panel-over-the-data-store.md)).

**Open it:** Command Palette → **TypeDBLite: Doc-Graph: Open a Store**. It reads the first workspace folder that is a project (one with a project marker, `.data/project.json` by default), or a directory you choose with **Doc-Graph: Choose Another Project…**. The status bar says what it read, for example `my-project · 130 documents`. Click it to read the store again; the view refreshes only when asked.

![The Doc-Graph panel: documents as coloured nodes joined by labelled links, with a search box and the kind and status facets on the left.](images/workbench/doc-graph.png)

_Documents as nodes, coloured by `kind`; the facets are on the left._

![Doc-Graph with one document selected: its facets and its neighbours, in and out, are listed on the right.](images/workbench/doc-graph-detail.png)

_A selected document: its facets, and its neighbours with each edge's label._

- **It only reads.** It calls the data store's queries and never a command, so it adds nothing to the store. A directory with no marker is not made a project by looking at it: you are offered **Create project**, and it is created only if you choose it.
- **An empty store** says so and offers **Ingest documentation**. It does not run the ingest itself.
- **Filter.** The sidebar lists every facet the documents carry (`kind`, `status`, `tags` and any other) with its values and counts. A document stays when, for each facet you chose, it has any of the chosen values.
- **Search.** The search box runs the store's content search and highlights the matches that the filter keeps. Text the store refuses (such as `~`) is reported with its reason.
- **Detail.** Click a node to see its facets and its neighbours, in and out, with each edge's label. Click a neighbour to follow it. The **Open file** button opens the document in the editor; a path that is absolute or climbs out of the project is refused, and a file that is gone says so.
- **Which graph.** It reads the graph named *Documentation*, which the ingest writes. With none by that name it reads the first graph in the store, and when the store holds two or more a picker lists them. A node with no `kind`, and an edge label it has not seen, are drawn as they are, in a neutral colour.
- **Size.** At most `typedblite.docGraph.nodeLimit` nodes (500, up to 5,000) are read, the first by id, and the status bar's tooltip says how many were not. An edge is kept only when both of its nodes were read. Above 500 nodes the layout is `breadthfirst` instead of the force layout, which takes seconds at that size.

## Ingest Documentation

**TypeDBLite: Ingest Documentation** reads a folder of Markdown into the project's document store and documentation graph, and shows what it did ([ADR-016](../architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md)).

**Run it** from the Command Palette, or right-click a folder or a `.md` file in the Explorer.

- **From the palette** it ingests the workspace's `docs/` when there is one, and asks for a folder when there is not. **From the Explorer** it ingests exactly what you clicked.
- **The project** is the workspace folder that holds the path, and it needs `.data/project.json`. A folder without one gets an error with a **Create project** button.
- **The report** is a one-line notification (files read, added, updated, unchanged, retired) with **Show report**, which opens the *TypeDBLite documentation* output channel: the graph's counts, then what was not stored (malformed front matter, unknown kinds, references that did not resolve), and last the links to no known document, each with file and line. The notification warns for the first kinds of problem and only *counts* links to no known document: a link to a file outside `docs/` and one to a file that is gone read the same, and the first kind is most of them.
- It runs the data store as a **second process** (`--sidecar --root <project>`), one per project, started on the first ingest.

![A notification reading Ingested docs: 5 files read, 5 added, with a Show report button.](images/workbench/ingest-report.png)

_The report notification, with **Show report**._

After an ingest, run **Doc-Graph: Open a Store** (or click its status-bar item) to see the result.

## TypeQLite in Markdown

- **In the Markdown editor**, code fenced as `typeql`, `typeqlite` or `tql` is highlighted while you write.
- **In the Markdown preview**, those blocks are highlighted as the editor would highlight them, in your colour theme, and again when it changes. The blocks of one page are read together, so a schema in one block resolves the labels in the next.
- **The preview reads your theme's files**, because VS Code offers no other way to get a theme's token colours. In a **remote window** (WSL, SSH, a container) the themes stay in your local VS Code, out of this extension's reach. Install the **TypeQLite Theme Bridge** in the local VS Code too, using that VS Code's own `code` command, not the one in the remote terminal ([its README](../../apps/vscode/theme-bridge/README.md)); otherwise the preview shows TypeQLite in its own colours. A theme whose colours are in a `.tmTheme` file gets the preview's own colours instead.
- On GitHub, TypeQLite code blocks are plain: GitHub has no TypeQL grammar.

## Settings

Open **Settings** and search for `typedblite`.

| Setting | Default | What it does |
| --- | --- | --- |
| `typedblite.host.node` | empty | The `node` that runs the engine host and the data store: a path, or empty for the one on PATH. Node 22.16 or newer. A **machine** setting, so a repository cannot choose what runs. Changing it ends the running host. |
| `typedblite.notebook.maxRows` | 1000 | Rows of an answer a notebook cell shows. The rest are counted, never dropped silently. |
| `typedblite.explorer.rowLimit` | 100 | Rows the explorer's Table shows, and the limit on every expansion. 1 to 100,000. |
| `typedblite.explorer.nodeLimit` | 500 | Most nodes the explorer's Graph draws. Past it they are counted, not drawn. 1 to 10,000. |
| `typedblite.docGraph.nodeLimit` | 500 | Most nodes Doc-Graph reads from a store. 1 to 5,000. |
| `typedblite.dataStore.path` | empty | A `data-store` binary (`main.mjs`) to run instead of the bundled one. For development and checkouts. A **machine** setting. |

## Commands

All are in the Command Palette unless a note says otherwise. **Explorer** and **Doc-Graph** commands are under the category *TypeDBLite*; **notebook** commands under *TypeQLite*.

### Explorer

| Command | What it does |
| --- | --- |
| Explorer: Open a Store… | Choose in-memory (with or without the workspace schema) or a SQLite file |
| Explorer: Close the Store | Releases the store. Commit first if a transaction holds writes you want to keep |
| Explorer: Run the Statement at the Cursor | Ctrl+Enter / Cmd+Enter in a TypeQLite file |
| Explorer: Begin a Transaction · Commit · Rollback | Transaction control; see [Transactions](#3-transactions) |
| Explorer: Refresh the Schema | Re-reads the schema (a store must be open) |
| Explorer: Show the Schema Graph | Draws the schema (a store must be open) |
| Explorer: Browse the Instances of a Type… | Runs a limited `match … isa` |
| Explorer: Run Again from History… | Pick from this session's statements |
| Explorer: Save the Statement as a Query… · Run a Saved Query… · Delete a Saved Query… | Named statements for the workspace |
| Explorer: Export the Results… | CSV, JSON or PNG |

### Notebook (a notebook must be active)

| Command | What it does |
| --- | --- |
| Restart the Notebook's Store | A fresh, empty store |
| Choose the Notebook's Store… | Memory, an existing file, or a new one, and the commit mode |
| Commit the Notebook's Changes · Roll Back the Notebook's Changes | Only while the notebook holds changes |
| Export the Notebook as a TypeQLite Script… · …as Markdown… | Writes a file; no outputs |

### Documentation

| Command | What it does |
| --- | --- |
| Ingest Documentation | Palette, and the Explorer's right-click menu on a folder or `.md` file |
| Doc-Graph: Open a Store | Reads the project's graph and opens the panel |
| Doc-Graph: Choose Another Project… | Reads a different directory |

### For other extensions and scripts

These are hidden from the palette because they have no meaning typed by hand:

- `typedblite.host.request` runs an engine-host operation: `executeCommand('typedblite.host.request', 'session.open', { schema })` answers the host's envelope. The extension's exported API offers `host.call(operation, input)`, which answers the data and throws a `HostRequestError` carrying the host's `code`. The operations are listed in [the engine host's README](../../apps/engine-host/README.md).
- `typedblite.explorer.state` and `typedblite.docGraph.state` report each panel's state; the other `graph.*`, `expand`, `detail` and `docGraph.*` commands carry messages between a panel and the extension.

## Troubleshooting

| You see | Cause and fix |
| --- | --- |
| A message that `node` is missing, too old, or has no `node:sqlite` | Install Node 22.16 or newer, or set `typedblite.host.node` to one. In a remote window, set it on the remote, since it is a machine setting. |
| No **▶ Run** lens | The lens needs the engine host, so a missing or unsuitable `node` hides it. Run the command once and it says why. |
| *No store is open* | Open one first: **Explorer: Open a Store…**. |
| `SESSION_NOT_FOUND` | The host process died and restarted. Reopen the session (in a notebook, run the next cell: it starts a new, empty store). |
| A label is a warning, not an error | Expected: [unknown labels are only warnings](#unknown-labels-are-only-warnings). |
| The Graph tab has nodes and no edges | No row states the relationship. Bind the role in the same row as the relation and its player: `match $r isa employment, links ($role: $p); select $r, $role, $p;`. Naming the roles (`links (employee: $p)`) gives you the things but no edges, because the answer then holds no role. |
| The schema tree says *out of date: refresh* | A `define` ran after it was read. Press the refresh icon. |
| Doc-Graph says there is no project | The directory has no `.data/project.json`. Choose **Create project** when it offers, or run the Ingest. |
| Doc-Graph says the store has no documents | Run **Ingest Documentation**, then click the Doc-Graph status-bar item. |
| TypeQLite code in the Markdown preview is in the wrong colours | A remote window: install the Theme Bridge locally ([above](#typeqlite-in-markdown)). |

## Limits

- One workspace is one schema (see [the editor](#the-editor)). A notebook is its own.
- The debugger runs in memory only, and does not evaluate expressions.
- The explorer's schema graph draws declared edges only; inheritance is not worked out for you.
- The explorer and Doc-Graph read and draw at most the limits above; every limit says how much it left out.
- What TypeQLite itself does not support is in [Known limitations](known-limitations.md) and [the language guide](typeqlite-language.md).

## Where next

- [The five-minute tour](five-minute-tour.tql.md): a notebook to open in the Workbench.
- [The TypeQLite language](typeqlite-language.md): what you can write.
- The design decisions: [ADR-008](../architecture/adr-008-the-typeqlite-editor-is-a-langium-language-server-in-this-repository.md) (editor), [ADR-011](../architecture/adr-011-the-workbench-runs-typeqlite-in-a-separate-engine-host-process.md) (engine host), [ADR-012](../architecture/adr-012-the-notebook-is-a-markdown-file-run-on-the-engine-host.md) (notebooks), [ADR-014](../architecture/adr-014-the-debugger-replays-a-recording-of-each-statement-from-the-engine-host.md) (debugger), [ADR-017](../architecture/adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md) (explorer), [ADR-018](../architecture/adr-018-the-doc-graph-explorer-is-its-own-panel-over-the-data-store.md) (Doc-Graph).
