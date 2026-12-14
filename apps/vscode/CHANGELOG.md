# Changelog

All notable changes to the TypeDBLite extension. From 0.3.3 it has the same version as the TypeDBLite npm
packages. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.1.1] - 2026-12-14

No change to the extension: its version follows the TypeDBLite bundle's.

## [1.1.0] - 2026-12-13

No change to the extension: its version follows the TypeDBLite bundle's.

## [1.0.0] - 2026-12-04

The first 1.0 release, and the feature-complete Workbench: the editor, notebooks, the debugger, the graph explorer, the doc-graph
explorer and documentation ingest. It has the version of the TypeDBLite npm packages, which are 1.0.0 too. The full guide, with
where to find every feature, is [The TypeDBLite Workbench](https://typedblite.dev/guide/workbench/).

### Added
- **The doc-graph explorer: TypeDBLite: Doc-Graph: Open a Store.** Draws a data store's documentation graph (a node per document coloured by
  its `kind`, an edge per link with its label), with a filter over every facet, a search over the store's content, a detail panel with
  each document's neighbours and an *Open file* button, and a picker when the store holds more than one graph. It only reads, and
  reads at most `typedblite.docGraph.nodeLimit` nodes (500). The status bar says what it read.
- **The explorer: history, saved queries and export.** Run again from this session's history; save statements by name for the
  workspace, run and delete them; export the Table as CSV or JSON, and the Graph as JSON or a PNG, to a file you choose. The
  panel has an **Export…** button.
- **The explorer: exploring from a node.** Right-click a node in the Graph to load its attributes, the relations it plays in or a
  relation's players, for it or for every node of its type; double-click for a thing's detail. Each is a read with a limit, shown in
  the Log. **Explorer: Browse the Instances of a Type…** and a search icon on a type in the schema tree.
- **The explorer: the answer as a graph.** A **Graph** tab in the results panel (Cytoscape.js): things as nodes by kind, the roles
  labelled on `links` edges, zoom, pan, drag, a click highlights a node's neighbourhood and a search finds nodes by iid, value, type
  or label. Setting `typedblite.explorer.nodeLimit`.
- **The explorer: the schema.** While a store is open, a *TypeDBLite Schema* tree in the Explorer sidebar lists its types with what
  each declares, and **Explorer: Show the Schema Graph** draws the declared `sub`, `owns`, `relates` and `plays` edges (Cytoscape.js).
  Read when a store opens and on Refresh only; a `define` marks it out of date.
- **The explorer: Run, and the results.** *Explorer: Open a Store…*, then Ctrl+Enter or a Run lens on a statement in a `.tql` file:
  the answer opens beside the editor as Log, Table and Raw. The status bar shows the store and its transaction (`auto`, `manual`,
  `manual*` when a transaction holds a write), with Begin, Commit and Rollback. Setting `typedblite.explorer.rowLimit`.
- **TypeDBLite: Ingest Documentation**, on the Command Palette and on the Explorer menu for a folder and for a Markdown file. It
  runs the data store's `documentation.ingest` over a sidecar process the extension starts for the project, and shows the report
  in a notification and the *TypeDBLite documentation* output channel. The setting `typedblite.dataStore.path` names the
  `data-store` binary to run. The data store is bundled in the extension (`out/data-store/main.mjs`), so the command works from the `.vsix` with nothing else installed.

## [0.3.4] - 2026-11-29

### Fixed
- A comment no longer changes what a statement is. A `redefine` or `undefine` after a comment reported success and
  changed nothing, a `define` after one was refused, and a comment which said `insert` turned a read into a write.

## [0.3.3] - 2026-11-29

The extension and the TypeDBLite npm packages are now one bundle, at one version. The engine it runs has these changes
since 0.3.2.

### Added
- A function can return entities and relations.

### Fixed
- `undefine` and `redefine` are applied. They reported success and changed nothing.
- A query through a parent relation no longer confuses same-named roles of two of its kinds, which could answer links
  that are not there.
- A recursive function over a tree answers in seconds where it could take minutes or not finish.

### Changed
- A recursive function over data that loops is refused by name, where it used to run out of stack.

## [0.3.2] - 2026-11-26

### Fixed
- Links in the extension's README on Open VSX, to the architecture records, the engine host and the Theme Bridge, led
  to pages that do not exist.

## [0.3.1] - 2026-11-26

The first published release, with the editor, notebooks and the debugger. Earlier versions were never published.

### Added
- Diagnostics as you type: parse errors, and every rule the TypeDBLite engine enforces at parse time.
- One workspace is one schema: a type defined in any `.typeqlite` or `.tql` file resolves from every other,
  and labels in queries resolve to their definitions.
- Go to definition, find references, an outline, workspace symbols, folding and hover.
- Completion, rename, and quick fixes.
- The TypeDBLite mark as the icon of `.typeqlite` and `.tql` files, in light and dark forms. VS Code uses it
  when your file icon theme has no icon of its own for TypeQLite.
- Formatting, and semantic highlighting that colors a label by what it resolves to and keywords by kind.
- **The TypeQLite debugger.** F5 on a `.tql` or `.typeqlite` file runs it in a fresh in-memory store, after any
  schema and seed files the launch names. Step through statements, stages, and a `match`'s steps in the order the engine
  runs them; see each step's rows, counts and dropped rows; break on a line, on a row-count condition, where TypeQLite
  refused, or where a step's rows ran out; step back through what was recorded. No store on disk is ever opened.
- **TypeQLite notebooks.** A Markdown file whose `typeql` fences are code cells: `*.tql.md` opens as a notebook, and any `.md`
  file by "Open With". Run a cell, Run All, Run Above and Below, and Restart: the cells run on the TypeDBLite engine, in one
  store kept from cell to cell, and answer with a table, JSON, the engine's execution facts, or its own refusal on the cell. The
  language features work across a notebook's cells, and each notebook is a schema of its own. A notebook runs in memory until
  you choose a store file and when its writes become permanent (hold changes until you commit, or commit each statement); the
  choice is never saved in the notebook. Export as a `.tql` script or as Markdown. Saving never writes outputs, and an unedited
  notebook is written back byte for byte.
- **The engine host**, bundled and started as a process on first use, with a `node` it checks first (`typedblite.host.node`):
  needs Node 22.16 or newer. Other extensions reach it through the command `typedblite.host.request`.
- TypeQLite code blocks colored in your theme, in the Markdown preview and the Markdown editor. In a remote
  window, the preview needs the optional TypeQLite Theme Bridge, installed in your local VS Code.
