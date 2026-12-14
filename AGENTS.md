# AGENTS.md — Working in TypeDBLite

This file is for AI agents and automated tools working in this repository. It describes the layout, the invariants, and the conventions that must be respected when making changes. Human contributors: start with [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/](docs/README.md), which say the same things at greater length.

---

## Repository layout

```mermaid
flowchart LR
  root["typedblite/"] --> libs["libs/"]
  root --> apps["apps/"]
  root --> fixtures["test-fixtures/schemas/<br/>shared TypeQLite schemas used by several suites"]
  root --> config["nx.json · package.json · tsconfig.base.json · vitest.shared.ts<br/>Nx task graph · npm workspaces root · path aliases · shared Vitest config"]
  libs --> language["language/<br/><b>@typedblite/language</b><br/>grammar, AST, language services"]
  libs --> runtime["runtime/<br/><b>@typedblite/runtime</b><br/>interpreter, storage, change log"]
  libs --> revision["content-revision/<br/><b>@typedblite/content-revision</b><br/>revision identifiers"]
  libs --> session["session/<br/><b>@typedblite/session</b><br/>session core, statement classifier"]
  libs --> nodehost["node-host/<br/><b>@typedblite/node-host</b><br/>Node host adapter: database handle, transactions"]
  libs --> typedbserver["typedb-server/<br/><b>@typedblite/typedb-server</b><br/>engine adapter for a TypeDB 3.x server (ADR-019)"]
  libs --> conformance["conformance/<br/><b>typedblite-conformance</b><br/>TypeDB behavior spec and report card"]
  libs --> debugger["debugger/<br/><b>@typedblite/debugger</b> (private)<br/>the TypeQLite debug adapter (ADR-014)"]
  libs --> docingest["doc-ingest/{domain,application,infrastructure}/<br/><b>@typedblite/doc-ingest-*</b><br/>the documentation ingest: pure extraction, its use case, and its file reader (ADR-016)"]
  libs --> stores["document-store-*/ · graph-store-*/ · persistence-domain/<br/><b>@typedblite/document-store-*</b>, <b>@typedblite/graph-store-*</b><br/>the document and graph store contexts (ADR-015)"]
  apps --> cli["cli/<br/><b>typedblite</b><br/>the CLI: REPL and file runner"]
  apps --> host["engine-host/<br/><b>@typedblite/engine-host</b> (private)<br/>NestJS CQRS host that runs statements in sessions (ADR-011)"]
  apps --> datastore["data-store/<br/><b>@typedblite/data-store</b><br/>one binary over the stores: CLI, REPL, sidecar, HTTP, MCP (ADR-015)"]
  apps --> vscode["vscode/<br/><b>typeqlite</b> extension<br/>the TypeQLite editor: a Langium language server"]
```

## Dependency graph

```mermaid
flowchart LR
  cli --> session
  session --> runtime
  node-host --> runtime
  engine-host --> session
  engine-host -.->|devx-micro app-*| transports[CLI, REPL, sidecar, HTTP]
  engine-host -.->|MCP SDK| mcp[MCP: stdio, HTTP]
  vscode -.->|ships the host's bundle, runs it as a process| engine-host
  vscode -.->|ships the data store's bundle, runs it as a process| data-store
  engine-host --> runtime
  sync-demo --> runtime
  conformance --> runtime
  runtime --> language
  runtime --> content-revision
  vscode --> language
  vscode --> debugger
  debugger --> notebook
  data-store --> document-store-infrastructure & graph-store-infrastructure & doc-ingest-infrastructure
  doc-ingest-infrastructure --> doc-ingest-application
  doc-ingest-application --> doc-ingest-domain & document-store-application & graph-store-application
  data-store -.->|MCP SDK| mcp
  document-store-infrastructure --> node-host
  graph-store-infrastructure --> node-host
  typedb-server -->|types only| node-host
  typedb-server --> runtime
  data-store -.->|loaded only for --engine typedb| typedb-server
```

`apps/sync-demo` (the offline-first sync demo) depends on `@typedblite/runtime` only, through its public entry points — never `src/` (its feature doc's invariant 3).

Build order is enforced by Nx. `runtime` must build before `cli` and `conformance`. `language` and `content-revision` must build before `runtime`.

---

## Build and test commands

Always run from the workspace root.

```bash
# Build everything (respects dependency order)
npm run build

# Test everything
npm run test

# The whole gate, from a clean tree: build, typecheck, tests with the coverage floor, WASM, browser, e2e.
# CI runs most of it, but not all, and only when started by hand (CONTRIBUTING.md). `-- --quick` skips the last three.
npm run gate

# Type-check everything
npm run typecheck

# Single project — replace <project> with the Nx project name
npm exec nx -- run <project>:build
npm exec nx -- run <project>:test
npm exec nx -- run <project>:typecheck
```

Nx project names (not the npm package names):
- `typeqlite-language` — `@typedblite/language`
- `typedblite-runtime` — `@typedblite/runtime` (no `typecheck` target; `build` type-checks). Also `bench`, the load test: timings on real schemas and data, never part of `test` ([docs/development/performance.md](docs/development/performance.md))
- `content-revision` — `@typedblite/content-revision`
- `typedblite-conformance` — also has `report`
- `acceptance` — `@typedblite/acceptance` (private), the Cucumber/Screenplay features for every store command and query; `test` runs the guard (`tools/check-acceptance.mjs`) and then the features, and depends on `data-store:build`
- `typedblite` — the CLI, npm package `typedblite` (it was `typedblite-cli`; `npx typedblite` needs the unscoped name)
- `typedblite-notebook` — `@typedblite/notebook` (private), the notebook's pure logic shared by the extension and the browser page (ADR-012, ADR-013): the Markdown file format, the cell runner (it runs a cell through anything that answers the host's operations), the output model, the per-notebook session bookkeeping and the export. No VS Code, no host, no engine
- `typedblite-session` — `@typedblite/session`, a session over the engine (transactions, restart) and the statement classifier, shared by the CLI and the host; no NestJS
- `typedblite-node-host` — `@typedblite/node-host` (published), the Node host adapter an application's repositories are written against: `TypeDBLiteDatabase` over a five-method engine port (`EmbeddedDatabase`, default the runtime's `SqliteEngine`), callback transactions serialized per handle and refused from inside themselves (`AsyncLocalStorage`), `openSchemaDatabase`, the row readers, TypeQLite literals, `readSchemaFile`, and `loadTypeDbLiteRuntime`, which loads the engine lazily so a CommonJS host can `require` the package. Errors are thrown and cells keep the engine's concept wrappers, which is why it is not built on `@typedblite/session`. Node only. Its `test` builds first: `commonjs-host.test.ts` `require`s the built `out/` from a CommonJS script
- `typedblite-typedb-server` — `@typedblite/typedb-server` (published, ADR-019), an engine for `node-host`'s port on a TypeDB 3.x server over its HTTP API, with its own `fetch` client (`typedb-client.ts`; no driver). It depends on `node-host` for types only and on `runtime` for diagnostics; nothing depends on it but a composition root that chooses it (the data store imports it only for `--engine typedb`). One write at a time per engine; reads lift TypeDB's 10,000-answer limit and a truncated answer throws. `test` needs no server (a stubbed client); `test-server` runs the engine contract suite (`libs/node-host/test/engine-port.contract.ts`) and `server-test/` against `TYPEDB_URL`, and is run by the manual and nightly `.github/workflows/typedb-server.yml` on TypeDB 3.10.4, as is `acceptance:test-server` (both stores on the server)
- `typedblite-debugger` — `@typedblite/debugger` (private), the TypeQLite debug adapter (ADR-014): a DAP session over a `:memory:` session on the engine host, recording one statement at a time through `session.debug` and stepping through the recordings. It declares the host's wire shapes itself (`test/wire.test.ts` proves them against the runtime's, record by record) and depends on neither the runtime nor the session package; its DAP specs run over a socket against an in-process stand-in for the host, and `apps/vscode/test/debug-adapter.test.ts` runs them against the real host bundle
- `engine-host` — `@typedblite/engine-host` (private), the workbench's NestJS CQRS host (ADR-011), built on `@devx-micro/app-*`: the core, and the CLI, REPL, sidecar, HTTP and MCP transports (`typedblite-host`; HTTP and HTTP MCP are loopback only, and MCP is read-only unless `--mcp-write`). Its process specs run the built `out/main.js` and the bundle `dist/sidecar.cjs` (target `bundle`, which the extension ships), so `test` builds and bundles first
- `persistence-domain`, `{document,graph}-store-{domain,application,infrastructure}`, `data-store` — the store contexts and their binary (ADR-015), published in the bundle. Each context is three layers: the domain has no framework and depends only on other domains; the application holds the commands, queries and handlers on the NestJS CQRS buses and uses only its domain; the infrastructure holds the TypeDBLite-backed repository and the runtime module a composition root imports, over `@typedblite/node-host`, and may use its application layer. `apps/data-store` is the only composition root: it finds the project through its project marker, `.data` unless `DATA_STORE_MARKER_DIR` names another (`@devx-micro/project-marker`), gives each store an explicit `storagePath` beneath it, and takes its transports from `@devx-micro/app-*`, except MCP (stdio, `--mcp`), which is `src/app/mcp.ts` over the MCP SDK: read-only unless `--mcp-write`, the line being a descriptor's `kind`. The `bundle` target makes `dist/main.mjs` for the editor (ESM, because `main.ts` finds out whether it is the entry point from `import.meta.url`; the two schemas are copied beside it, and `test/bundle.test.mts` runs it). `--root <dir>` after `--sidecar`, `--mcp` or `--repl` is `DATA_STORE_ROOT`, for a client that cannot set a working directory. A descriptor is offered as a tool only if it declares an `inputSchema`, which a spec proves agrees with its `validate`. Infrastructure and app tests are `test/*.test.mts`; unit specs sit beside the source as `src/**/*.spec.ts`. They came from a private repository with their history; a comment's ADR citation (ADR-002, ADR-003, ADR-004) means this repository's ADR
- `doc-ingest-domain` — `@typedblite/doc-ingest-domain` (published, ADR-016), the documentation ingest's pure extraction: a file's path and text in; a document, its facets, its references and its links out. No I/O, no framework: its specs scan its source and fail on any import that is not relative or the document store domain (`purity.spec.ts`), and `tsconfig.src.json` sets `types` to an empty list so a Node global fails the build. It depends on `@typedblite/document-store-domain` and nothing depends the other way.
- `doc-ingest-application`, `doc-ingest-infrastructure` — `@typedblite/doc-ingest-application` and `@typedblite/doc-ingest-infrastructure` (published, ADR-016), the documentation ingest's use case and its file reader. The application holds `documentation.ingest` and a corpus-reader port and **reads no files**; the infrastructure is the only file-system code and never writes a file. Dependencies run one way (infrastructure → application → domain, and the application → both stores' application messages: it writes the documents and then the documentation graph, a node per document and an edge per resolved reference or link), and each library has a spec that enforces its imports.
- `typedblite-explorer` — `@typedblite/explorer` (private), the graph explorer's pure logic (ADR-017): a run's answer as the Log, Table and Raw views (`resultsOf`), the `ExplorerSession` over the engine host (store, schema files, transactions, nothing written unless the user chose; `schema()` reads `schema.get` and tracks when it is out of date), `schemaGraph` and `schemaTree` (declared edges only, never worked-out inheritance), `answerGraph` (an edge only where one row of the answer states it), `neighbourhood` and `searchGraph`, `expansionQuery`/`mergeGraphs`/`detailOf`/`browseStatement` (every expansion a read with a limit, an iid or type name the engine did not give refused), `History`, `SavedQueries` (over a `Memento`-shaped store; damaged data reads as empty), `tableToCsv`/`tableToJson`/`graphToJson` and `pngPayload` (only a PNG data URL, at most 20 MB, is ever written), `statementAt`, the panel's HTML (`renderResults`, escaped) and the messages the panels and the extension share. No `vscode`, no DOM; `test/host.test.ts` runs it against the real host bundle
- `typeqlite-vscode` — the VS Code extension `typedblite-workbench`; also has `package`, `e2e` and `smoke` (Playwright drives the installed extension in a real VS Code: `apps/vscode/smoke/`). It bundles the engine host's sidecar (`sync-host` copies `engine-host:bundle`'s `dist/sidecar.cjs` to `out/host/`) and starts it as a process with a `node` it probes; it also runs the graph explorer (`src/explorer/`: `register.ts` is the `vscode` calls, `webview/panel.ts` the script inside the results panel (with `webview/answer-draw.ts`, the Graph tab's Cytoscape drawing), built as a browser IIFE to `out/explorer/panel.js`; `schema-view.ts` the schema tree view in the Explorer sidebar and `webview/schema-graph.ts` the Cytoscape.js script of the schema graph panel, which reload the schema only when a store opens or the user refreshes; the decisions are in `@typedblite/explorer`); it also draws the documentation graph of a data store (`src/doc-graph/`, ADR-018: `register.ts` is the `vscode` calls, `webview/doc-graph.ts` the Cytoscape script built to `out/doc-graph/doc-graph.js`; `store.ts` reads through the sidecar, queries only and bounded by `typedblite.docGraph.nodeLimit`; `model.ts`, `facets.ts`, `focus.ts`, `detail.ts`, `search.ts` and `project-file.ts` are the pure, tested decisions; the explorer defines no kinds or facet names, and the file it opens is refused unless it is inside the project); it also bundles the data store (`sync-data-store` copies `data-store:bundle`'s `dist/main.mjs` and the two schema files to `out/data-store/`) and runs it as a sidecar per project (`src/data-store/`: `DataStoreClient` over `--sidecar --root <project>`, and *Ingest Documentation* on the palette and the Explorer menu, ADR-016); it also provides the debugger (`src/debug/register.ts`, ADR-014: the `typeqlite` debug type, an inline adapter from `@typedblite/debugger` over the extension's `HostClient`, a configuration provider for F5 on a file) and notebooks (`src/notebook/`, ADR-012): `serializer.ts` is VS Code's model over the Markdown file format in `@typedblite/notebook`, which also holds the cell runner, the session bookkeeping (one session per notebook, a store the user chooses) and the export; `cell-output.ts` turns its outputs into VS Code's; a notebook is a schema of its own (`schemaOwnerOf` in `@typedblite/language`); 🔴 it never *imports* the host, the runtime or the session package (`manifest.test.ts` checks)
- `playground` — `typedblite-playground`, TypeQLite in a browser: the engine on WASM SQLite in a worker, and Monaco with the real language server over LSP in another. It also builds the browser notebook (`src/notebook/`, ADR-013: `docs/guides/try-it.tql.md` run in a page, a kernel in a worker that answers the host's operation names over a `Session`); also has `test-browser` and `serve`. In the website's `astro dev` only, it can run a program on a TypeDB server too (`src/dev/typedb-dev.ts`, middleware at `/__typedb` mounted by `apps/website/src/integrations/typedb-dev.mjs`; `npm run dev:typedb -- --site` starts it all): each run deletes and makes again `typedblite_playground`, and the built site never offers it
- `website` — `typedblite-website`, the `typedblite.dev` static site (Astro Starlight): pages generated from the repository's Markdown, the API reference (starlight-typedoc), the playground and the sync demo; targets `build-site`, `check`, `smoke` (Playwright over every interaction on the built site: `apps/website/smoke/`), `dev`, `serve` (it has no `build`, so `npm run build` does not build it; [docs/development/website.md](docs/development/website.md))
- `sync-demo` — `typedblite-sync-demo`, the offline-first sync demo; also has `smoke`, `test-browser`, `serve`, `demo` and `android-setup`/`android-apk`/`android-emulator`; and the in-browser hub (the hub in a Worker, three devices in one page, which the website serves at `/sync-demo/`): `build-browser`, `browser-hub` (serve, `npm run demo:browser`) and `test-browser-hub`

Coverage is enabled only on CI (`CI=true`), with an 80% floor on statements, lines and functions in
every project. 🔴 Never exclude a file to pass the floor unless it only runs inside a host the unit
runner lacks (VS Code, a browser or worker, Electron, a live TypeDB, a separate process). Exclude it by
name in the project's `vitest.config.ts`, saying where it is run instead ([Testing](docs/development/testing.md)).
Test suites time out at 30 seconds per test.

### Packaging

Eighteen packages are published to npm, at one version, by Nx release: `@typedblite/content-revision`,
`@typedblite/language`, `@typedblite/runtime`, `@typedblite/session`, `@typedblite/node-host`, `@typedblite/typedb-server` and the CLI, `typedblite`; the stores' seven
libraries (`persistence-domain` and the document and graph stores' domain, application and infrastructure layers); the documentation ingest's three libraries (`@typedblite/doc-ingest-{domain,application,infrastructure}`);
and `@typedblite/data-store`. They are listed in
`tools/publishable.mjs`, which must agree with `release.projects` in `nx.json`; that file also lists `LOCKSTEP_PRIVATE`, the private libraries (`explorer`, `debugger`, `notebook`) that are never published and take the bundle's version, so `release.projects` is both lists.
[Releasing](docs/development/releasing.md) is the process; [Versions and compatibility](docs/guides/compatibility.md)
is what a version promises.

```bash
npm run check-packages   # what `npm publish` would ship, read from `npm pack --dry-run` (after a build)
npm run clean-room       # the tarballs installed in an empty directory and used (needs the registry)
npm run tour             # docs/guides/five-minute-tour.tql.md (a notebook): its shell and Node steps run as written, from the tarballs (needs the registry)
npm run check-api        # the API reference builds cleanly, and every type the API mentions is exported
npm run docs:api         # the standalone HTML API reference, in dist/api (the site builds its own: apps/website)
```

- 🔴 A published package has a `files` allowlist. Without one npm falls back to `.gitignore`, which excludes
  `out/`: the runtime once would have shipped its sources and tests and no JavaScript.
- A private workspace package (conformance, the demos, the playground, the extension) depends on a published one
  at `"*"`, never an exact version, so a release that bumps the published packages leaves it linked to the
  workspace copy.
- `@sqlite.org/sqlite-wasm` versions all carry a `-buildN` suffix, a semver prerelease, so a range such as
  `^3.54.0` matches none of them. The runtime's optional peer range names the tested SQLite version's builds.
- The registry for publishing is set on `nx-release-publish` in `nx.json`, not in a manifest.
- 🔴 **What an entry point exports is public API**, covered by semver. The runtime's entry points
  (`index.browser.ts`, `index.ts`) name every export, never `export *` from a module, and
  `test/public-api.test.ts` pins the list of values. Adding or removing one is a decision: update the test and
  the changelog. Something public in JavaScript only so the engine's own modules, or the conformance suite, can
  reach it is marked `@internal` in its doc comment: left out of the API reference and not covered.
- A public signature may only mention exported types. `npm run check-api` fails on one it doesn't.

---

## Language and grammar

The TypeQLite grammar is in [libs/language/src/typeqlite.langium](libs/language/src/typeqlite.langium). It is a [Langium](https://langium.org) grammar.

**To regenerate the AST after a grammar change:**

```bash
cd libs/language
npm run langium:generate
```

This regenerates `src/generated/ast.ts`, `src/generated/grammar.ts`, and `src/generated/module.ts`, and then the TextMate grammar, `syntaxes/typeqlite.tmLanguage.json` (`scripts/generate-textmate.mts`). `src/generated/` and `syntaxes/` are gitignored: the `build`, `test` and `typecheck` targets regenerate it first (`langium-generate`), so commit the grammar, not the output.

**Grammar scope discipline.** A construct is added to the grammar only when a real caller needs it. The rule is "find the caller first". The TypeDB behavior spec (`libs/conformance/spec/`) is a first-class caller — if the spec's Background steps require a construct, add it.

**Every keyword needs a TextMate scope.** The TextMate grammar takes its keywords from the Langium grammar and their scopes from `KEYWORD_SCOPES` in `typeqlite-textmate.ts`: `keyword.control`, `storage.type` for kinds, `storage.modifier` for value types, and so on, the same scopes as TypeDB's TypeQL grammar, so a theme colors TypeQLite as it colors TypeQL. A new keyword fails `typeqlite-textmate.spec.ts` until it has one, and generation refuses a stale entry. Annotations are scoped by their `@`, with no entry.

**Annotation admissibility.** Which annotations are valid on which positions is tracked in the validator's admissibility table (`typeqlite-annotations.ts`). `@key` is enforced at write time by the runtime. All other annotations parse successfully, but their runtime semantics are tracked scenario-by-scenario on the conformance report card.

---

## Runtime

### SQLite binding contract

The interpreter works through a `SqliteDatabase` interface (`libs/runtime/src/sqlite-database.ts`), not against `node:sqlite` directly. Only `node-sqlite.ts` imports `node:sqlite`. When adding a new SQLite operation, add it to the interface and implement it in `node-sqlite.ts` **and** `wasm.ts`, then run `test-wasm` and `test-browser`.

**The runtime runs in browsers too** (ADR-009). `src/index.browser.ts` is the `browser` export condition: everything except `node-sqlite.ts` and `change-stream.ts` (the hub, `node:http`); `src/index.ts` re-exports it and adds those two. The interpreter's default opener is the conditional import `#default-opener` (package.json `imports`): `node:sqlite` under `node`, a refusal elsewhere. 🔴 Nothing reachable from `index.browser.ts` may import a `node:` module — `test/browser-entry.test.ts` bundles it for the browser and fails if it does. `content-revision` hashes with its own synchronous SHA-256 (`sha256.ts`), pinned to the `node:crypto` digest by `sha256.spec.ts`.

Key constraints:
- **Synchronous**. The interpreter runs ~250 SQLite calls inside transactions. No async binding satisfies the interface.
- **Named parameters without prefix.** `.all({ id })` binds `:id`. Adapters that require `{ ':id': id }` must translate.
- **`run()` must report `changes` exactly.** The change log uses `changes > 0` to decide whether a revision was new.
- **`exec` must handle multiple statements** in a single string (schema DDL uses this).

### Schema and data

The SQLite schema is generated from a TypeQLite `define` statement by `sqlite-generator.ts`. The interpreter in `interpreter.ts` translates TypeQLite queries to SQLite.

There is **no table per type**: the storage model mirrors TypeDB's. Every store has the same fixed tables — `thing` (one row per entity or relation), `attribute` (one row per type and value, ADR-006), `has` (ownership), `role_player`, `type_parent`, and `schema_*` tables. `@key`/`@unique` are a partial `UNIQUE` index on `has`; role players have foreign keys to `thing` (`PRAGMA foreign_keys = ON` on every connection). New storage is added additively (`CREATE TABLE IF NOT EXISTS`), never by changing an existing table's shape.

### Change log and replication

Every write appends to a change log. Revisions are `generation-digest` strings (`@typedblite/content-revision`). The revision is derived deterministically from content, so the same edit on two nodes produces the same revision and converges rather than conflicting.

The hub exposes Server-Sent Events for spokes to subscribe to. The `ChangeStream` interface (`change-stream.ts`) is the hub's side. `ChangeStreamClient` (`change-stream-client.ts`) is the spoke's side.

A store accepts a revision from a peer only if it is derived from what the record carries (`revisionProblem` in `change-log.ts`; ADR-003's amendment of 2026-11-15). A test that pushes a hand-written `rev` such as `'1-abc'` is refused: derive it with `computeRevision`.

**Do not change the revision algorithm** in `content-revision/src/lib/revision.ts` casually. 🔴 The CouchDB parity oracle that once proved these semantics was removed (2026-09); `test-oracle` now only runs an FTS parity test against an external index. Nothing re-checks CouchDB parity, so a change here needs its own tests and an ADR-003 amendment. The hash itself is pinned to the pre-ADR-009 `node:crypto` digest by `sha256.spec.ts`.

---

## Conformance

`libs/conformance/` vendors the TypeDB behavior specification as Cucumber `.feature` files under `spec/`. The test suite (`test/conformance.test.ts`) runs every scenario and compares against `baseline.json`.

### Deviations

Intentional failures are declared in `deviations.yaml`:
- Each entry needs an **owner**: an ADR number (`adr-NNN`) or a defect record id.
- An entry whose scenario starts passing is reported by the run as `deviationsNowPassing`. Remove it in the same commit that fixes the behavior.
- Do not declare a deviation against a scenario that fails for a different reason (e.g. a Background step fails before the deviation is reached).

### Baseline

`baseline.json` records the last-known pass/fail count per feature file. The test fails if a scenario regresses below the baseline. Update the baseline when scenarios improve:

```bash
npm exec nx -- run typedblite-conformance:test     # fails on a regression AND on an unraised improvement
npm exec nx -- run typedblite-conformance:report   # the full card and a failure digest
# Raise the numbers in baseline.json by hand, in the same commit as the improvement
```

---

## Testing conventions

- 🔴 **Every domain command and query has a Cucumber feature, written as Screenplay** (`libs/acceptance`, project `acceptance`, private). A new `*Command` or `*Query` class in an application library's `*-messages.ts` ships with `features/<context>/<name>.feature` and an action in `features/support/<context>.ts`, and `tools/check-acceptance.mjs` (`npm run check-acceptance`, the first step of `acceptance:test`) fails by name when either is missing. Scenarios run the real buses over in-memory stores. See [libs/acceptance/README.md](libs/acceptance/README.md).
- 🔴 **A project's tests are type-checked before they run.** Vitest strips types, so a spec with a type error passes `nx test` and fails only where the specs are type-checked. Every project with a `test` and a `typecheck` target lists `typecheck` in the test target's `dependsOn`, so `nx test <project>` stops on the error the gate would; `tools/check-test-typechecks.mjs` (run first by `npm run typecheck`, so by the gate and CI) fails naming a project that does not. A project with no `typecheck` target must be named in the script's `EXEMPT` with the reason (today none: `typedblite-runtime` got one, `libs/runtime/tsconfig.spec.json`).
- Test files for `libs/language` live in `libs/language/test/` with `.spec.ts` extension.
- Test files for `libs/runtime` live in `libs/runtime/test/` with `.test.ts` extension.
- Test files for `apps/cli` live in `apps/cli/test/` with `.test.mts` extension.
- The five-minute tour is a notebook and is played by `apps/vscode/test/tour-journey.test.ts` (one timeline: cells on the notebook's kernel, commands in a real shell), `tour-structure.test.ts` (the page), the e2e, and `npm run tour` (the tarballs); `tools/tour-doc.mjs` is the one parser. `TOUR_RECORD=1` rewrites the printed answers: read the diff. See [Testing](docs/development/testing.md#the-five-minute-tour).
- Test files for the notebook (`apps/vscode/src/notebook/`) live in `apps/vscode/test/notebook-*.test.ts`. The format, the runner, the sessions, the outputs and the export are pure and tested there; `notebook-host.test.ts`, `notebook-store.test.ts` and `notebook-guide.test.ts` run cells through the **real host bundle** (`out/host/sidecar.cjs`) with no VS Code; `notebook-server.test.ts` drives the bundled language server with real notebook cells. The controller, the store commands and the server's notebook subclass run only in VS Code or the bundled server, so they are excluded from the unit coverage floor by name and covered by the e2e.
- Test files for `libs/session`, `libs/node-host` and `apps/engine-host` live in their `test/` directories with `.test.ts` extension. The host's specs call the CQRS buses through `@nestjs/testing`, with no transport and no VS Code.
- 🔴 NestJS is allowed in `apps/engine-host`, `apps/data-store` and the store contexts' application and infrastructure layers (`libs/{document,graph}-store-{application,infrastructure}`), and nowhere else: `@typedblite/runtime`, `@typedblite/language`, `@typedblite/session`, `@typedblite/node-host` and every `*-domain` library take no dependency on it (ADR-011 D2, amended by ADR-015), so the published CLI does not either.
- Test files for `apps/vscode` live in `apps/vscode/test/` (`.test.ts`, run by vitest against the built
  bundle; the Markdown preview's modules that import no `vscode` are tested from source). Its e2e (`nx run typeqlite-vscode:e2e`) packages the extension, installs the `.vsix` into a
  downloaded VS Code through `@vscode/test-electron`, and runs the cases there. It is off by default:
  run it when changing anything an editor sees. It needs a display (`xvfb-run` when headless).
- Language-service specs that involve more than one file use `libs/language/test/workspace.ts`, which
  builds several documents into one workspace with its own services and an in-memory file system.

## The editor

`apps/vscode` is a client plus a language server that runs `createTypeQLiteServices` unchanged
([ADR-008](docs/architecture/adr-008-the-typeqlite-editor-is-a-langium-language-server-in-this-repository.md)).
🔴 **Nothing the editor knows may reach the runtime.** The interpreter runs every check registered in
`ValidationRegistry` (through `validateSync`), so a check registered there is a runtime rule. An
editor-only diagnostic belongs in a `DocumentValidator` subclass, which the runtime never runs. The
file extensions it claims come from `langium-config.json`, and a test fails if the manifest differs.

Labels in queries (`isa person`, `has name`, role players) are plain `ID`s, not cross-references, and
must stay so (ADR-008 D5). The editor resolves them through `TypeQLiteLabels`, whose position table
(`sitesOf`, and `LABEL_POSITIONS` for completion) must change whenever the grammar gains a position
that names a type. `nx run typeqlite-vscode:package` builds `apps/vscode/dist/typedblite-workbench-<version>.vsix` (and the Theme Bridge's), named by `vsce` from each manifest; `e2e --packaged` finds them the same way. Every commit is signed off under the [DCO](DCO) (`git commit -s`), as the contributor's own certification. `package` also writes the `.vsix`'s `ThirdPartyNotices.txt` from the esbuild metafiles of the extension and the engine host (`tools/third-party-notices.mjs`); a new bundle that ships needs its metafile added there.

The extension also colors TypeQLite code blocks in VS Code's Markdown preview
([ADR-010](docs/architecture/adr-010-the-markdown-preview-highlights-typeqlite-in-the-editor-s-colours.md)).
The server classifies, through the `typeqlite/highlightBlocks` request: TextMate scopes from the
grammar file the extension ships, and the editor's own semantic tokens. The client only maps those to
the active theme's colors, which it reads from the theme's files (`src/markdown/theme.ts` restates
VS Code's rules for that). In a remote window the theme is not in the extension's host, so a second
extension, the TypeQLite Theme Bridge (`theme-bridge/`, `src/theme-bridge.ts`, `extensionKind: ["ui"]`),
reads the files where VS Code keeps them and answers `typeqlite.themeFiles`. `package` builds both
`.vsix` files, and `e2e` installs both. In the Markdown *editor*, `grammars/typeqlite-markdown-injection.json` injects the same TextMate grammar into fences of the same languages, and a manifest test keeps the two lists equal. 🔴 Keep TypeQLite knowledge out of `src/markdown/`: a keyword list or
token rule there would be a second definition of the language.
- Shared TypeQLite schema fixtures used by multiple suites live in `test-fixtures/schemas/`.
- `typedblite-runtime:test-wasm` runs the whole runtime suite on WASM SQLite, and `typedblite-runtime:test-browser` runs the engine in a real Chromium on OPFS (ADR-009). Run both after touching the binding interface, `src/wasm.ts` or `content-revision`. `test-oracle` needs an external search index and is not routine ([Testing](docs/development/testing.md#the-engine-on-wasm-sqlite)).

---

## Code style and conventions

- **TypeScript strict mode** throughout. No `any` without a reason documented inline.
- **ESM everywhere.** All packages use `"type": "module"`. Import paths in source use `.js` extensions (resolved to `.ts` by TypeScript's `bundler`/`NodeNext` strategy).
- **No default exports.** Named exports only.
- **No barrel re-exports of internal implementation.** Each package's `index.ts` exports only the public API.
- **Diagnostic codes** (`DiagnosticCode`) are the right way to report a schema or query problem from the runtime. Do not throw a plain `Error` for a user-visible condition that should produce a structured diagnostic.
- **Comments explain WHY, not WHAT.** A comment that restates what the code obviously does adds noise. A `🔴` marker in a comment means the note is non-obvious, was found through debugging or a spec reading, and would be easy to get wrong again. On an exported name, put such a note under `@privateRemarks`: the API reference leaves that tag out, and `npm run check-api` fails if a `🔴` or `⚠️` note would show there.

---

## Adding a new TypeQLite construct

1. Add the production rule to `libs/language/src/typeqlite.langium`.
2. Run `npm run langium:generate` inside `libs/language/`.
3. Give each new keyword a scope in `KEYWORD_SCOPES` (`typeqlite-textmate.ts`). The generator refuses until you do.
4. Update the admissibility table in `typeqlite-annotations.ts` if the construct accepts annotations.
5. Add validation in `typeqlite-validator.ts` if the construct has parse-time constraints.
6. Add SQLite generation in `libs/runtime/src/sqlite-generator.ts`.
7. Add interpreter handling in `libs/runtime/src/interpreter.ts`.
8. Add tests in `libs/runtime/test/` covering the new behavior.
9. Run the full conformance suite to check for regressions: `nx run typedblite-conformance:test`.

---

## Common mistakes to avoid

| Mistake | Why it matters |
|---|---|
| Importing `node:sqlite` outside `node-sqlite.ts` | Breaks the browser/WASM portability boundary |
| Using `async` in the interpreter's inner loop | The `SqliteDatabase` interface is synchronous by design |
| Hardcoding `:memory:` in a test | Use the fixture helpers; they create an isolated session per test |
| Declaring a deviation before the scenario's Background passes | The deviation isn't the real reason for failure yet |
| Changing revision semantics without new tests | CouchDB parity is no longer checked by any suite; stores written by different versions must still converge |
| Editing the grammar without regenerating locally | Tools run from source (`tsx`, vitest aliases) read `src/generated/`, which only `langium-generate` refreshes |
| Adding a construct to the grammar with no caller | Grammar scope is measured, not guessed — find the caller first |
| Squash-merging or rebase-merging a pull request | Merge pull requests with a merge commit only. Squashing collapses its commits into one, and rebasing rewrites their hashes: either loses the individual history, which the maintainer wants kept |
| Hosting a TypeDBLite store on OPFS in a SharedWorker or a service worker | Chromium has no synchronous OPFS handles there, so the store cannot open ("Missing required OPFS APIs"), and a SharedWorker has no nested `Worker` to delegate to. The store lives in a dedicated Worker; `apps/sync-demo/src/browser-hub/` has the shape that works |
| Trusting a gate after a dependency bump without a clean build | `build` is `tsc -b`, which is incremental: a library whose sources did not change is not re-emitted, so its dependants are judged against stale declarations, even with `--skip-nx-cache`. Delete `out/` and `*.tsbuildinfo` first (the `vscode-languageserver` 10 bump hid a type error for a whole phase this way) |

---

## Working with Nx

<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first — it has patterns for querying projects, targets, and dependencies
- When running tasks (build, lint, test, e2e, etc.), always prefer running through `nx` (`nx run`, `nx run-many`, `nx affected`) instead of the underlying tooling directly
- Prefix nx commands with the workspace's package manager (`npm exec nx build`) — avoids using a globally installed CLI
- You have access to the Nx MCP server and its tools; use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md` — not all plugins have this file, proceed without it if unavailable
- **Never guess CLI flags** — always check `nx_docs` or `--help` first when unsure

### Scaffolding and generators

For scaffolding tasks (creating apps, libs, project structure, setup), always invoke the `nx-generate` skill **first** before exploring or calling MCP tools.

### When to use nx_docs

- **Use for:** advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- **Don't use for:** basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally — don't call nx_docs just to look up generator syntax

<!-- nx configuration end-->
