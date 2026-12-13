<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/typedblite-logo-dark.svg">
    <img alt="TypeDBLite" src="docs/brand/typedblite-logo.svg" width="360">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/typedblite/typedblite/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/typedblite/typedblite/ci.yml?branch=main&amp;label=CI"></a>
  <a href="https://www.npmjs.com/package/@typedblite/runtime"><img alt="npm version" src="https://img.shields.io/npm/v/@typedblite/runtime?label=npm&color=e8590c"></a>
  <a href="https://github.com/typedblite/typedblite/blob/main/LICENSE"><img alt="License: MPL-2.0" src="https://img.shields.io/badge/license-MPL--2.0-blue"></a>
  <a href="https://github.com/typedblite/typedblite/blob/main/docs/guides/compatibility.md"><img alt="Node.js 22.16 or later" src="https://img.shields.io/badge/node-%E2%89%A522.16-339933"></a>
  <a href="https://github.com/typedblite/typedblite/blob/main/CONFORMANCE.md"><img alt="TypeDB conformance: 1,742 of 1,756 scenarios" src="https://img.shields.io/badge/TypeDB%20conformance-1742%2F1756-brightgreen"></a>
  <a href="https://github.com/typedblite/typedblite/blob/main/docs/development/testing.md"><img alt="Unit test line coverage" src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Ftypedblite%2Ftypedblite%2Fmain%2Fdocs%2Fbadges%2Fcoverage.json"></a>
</p>

# TypeDBLite

**TypeDBLite brings TypeDB's data model and the TypeQL query language into your own process.** It is a
TypeScript implementation over SQLite: no server and no native binary. It runs **TypeQLite**, a dialect of TypeQL 3.x,
on Node.js, and in a browser on WASM SQLite.

TypeDBLite is built on [TypeDB](https://typedb.com), with thanks (see
[Special Thanks to TypeDB!](#special-thanks-to-typedb)). It is an independent open-source project, not
affiliated with, sponsored by, or endorsed by TypeDB Ltd.

## Why

- **No server to run.** It runs inside your process, which suits edge processes, embedded applications,
  local developer tooling and browser workers: places where spinning up TypeDB's own standalone server is
  impractical. You keep the polymorphic type model, the schema-first design and the query language.
- **Offline-first sync.** Every write goes in a change log, and stores replicate hub-and-spoke, converge
  without conflict when two nodes make the same edit, and keep conflicting edits rather than discarding
  them. The [sync demo](apps/sync-demo/) runs a browser, a desktop app and a phone against one hub.
- **Measured, not claimed.** On TypeDB's own behavior specification, TypeDBLite passes **1,742 of 1,756
  scenarios**. Of the 14 that do not pass, 12 also fail on TypeDB itself. The run, the method and each
  non-passing scenario are in [CONFORMANCE.md](CONFORMANCE.md).

## What it is not, yet

TypeDBLite is an embedded library, not a server, and it is not TypeDB. Some of what is not there:

- **Some annotations are accepted and not enforced** on writes, such as `@card` bounds, `@range` and
  `@values`. Nothing is silently dropped, and the language guide lists them.
- **One writer at a time,** because SQLite allows one.
- **A hub needs authentication you add.** The change-stream handler has none, and the replication guide's
  Security section says what it does and does not protect against.

The full list, with the source of each item, is in [Known limitations](docs/guides/known-limitations.md).

## Install and first query

You need Node.js 22.16 or later. Run a statement with nothing to install:

```bash
npx typedblite --exec 'define entity person, owns name; attribute name, value string;'
```

Or add the engine to your project:

```bash
npm install @typedblite/runtime
```

The npm packages and the [VS Code extension](https://open-vsx.org/extension/typedblite/typedblite-workbench) are one
bundle, released together at one version. [Versions and compatibility](docs/guides/compatibility.md) says what a version
number promises.

### From source

The rest of this section runs from a clone of the repository.

```bash
npm install
npm run build
```

Run a TypeQLite statement against an in-memory database:

```bash
node apps/cli/out/main.js --exec 'define entity person, owns name; attribute name, value string;'
```

Start the interactive REPL:

```bash
node apps/cli/out/main.js --repl
```

Package and install the editor:

```bash
npm exec nx -- run typeqlite-vscode:package
code --install-extension apps/vscode/dist/typedblite-workbench-*.vsix
```

Run a `.typeqlite` file against a file-backed database:

```bash
node apps/cli/out/main.js --file schema.typeqlite --database my.db
```

Or try it in a browser, with three examples to start from: `npm run playground`, then open
<http://127.0.0.1:4400>. See the [playground](apps/playground/).

## Packages

| Package | Description |
|---|---|
| [`@typedblite/language`](libs/language/) | Langium grammar, generated AST, and language services for TypeQLite. Parsing, validation, formatting, semantic tokens, and scope resolution live here. |
| [`@typedblite/runtime`](libs/runtime/) | The engine: query interpreter, storage, schema changes, change log, replication and full-text search. The working database lives here. |
| [`@typedblite/content-revision`](libs/content-revision/) | Canonical state encoding and CouchDB-style generation-digest revision identifiers (ADR-003). Shared by the runtime's change log and external content-versioning consumers. |
| [`@typedblite/session`](libs/session/) | A TypeQLite session over the engine: one open store with transactions, a restart and a close, and the statement classifier the CLI and the engine host share. |
| [`@typedblite/debugger`](libs/debugger/) (private) | The TypeQLite debug adapter (ADR-014): the Debug Adapter Protocol over recordings the engine host makes of each statement. The VS Code extension runs it inline. |
| [`@typedblite/node-host`](libs/node-host/) | The Node host adapter: the database handle an application's repositories are written against, with transactions on one handle, the schema's report on open, row readers and TypeQLite literals. |
| [`@typedblite/typedb-server`](libs/typedb-server/) | An engine for `@typedblite/node-host`'s database handle that keeps the data on a TypeDB 3.x server, over its HTTP API, with transactions ([ADR-019](docs/architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md)). |
| [`typedblite-conformance`](libs/conformance/) | TypeDB's own behavior specification vendored as Cucumber features and run against TypeDBLite as a report card. The spec lives under `spec/`; `deviations.yaml` declares intentional gaps. |
| [`@typedblite/document-store-{domain,application,infrastructure}`](libs/document-store/domain/) | Documents with facets and tags, full-text search and replication, as a NestJS CQRS context over `@typedblite/node-host` (ADR-015). |
| [`@typedblite/graph-store-{domain,application,infrastructure}`](libs/graph-store/domain/) | Named graphs of nodes and edges, with replication, as a NestJS CQRS context over `@typedblite/node-host` (ADR-015). |
| [`@typedblite/doc-ingest-{application,infrastructure}`](libs/doc-ingest/application/) | The documentation ingest's use case (`documentation.ingest`, over a corpus-reader port, no file system) and its file-system reader, which never writes ([ADR-016](docs/architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md)). |
| [`@typedblite/doc-ingest-domain`](libs/doc-ingest/domain/) | The documentation ingest's pure extraction: a file's path and text in; a document, its facets, its references and its links out. No I/O and no framework ([ADR-016](docs/architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md)). |
| [`@typedblite/persistence-domain`](libs/persistence-domain/) | The execution-diagnostic shape the stores report. Depends on nothing. |
| [`@typedblite/data-store`](apps/data-store/) | One binary over the document and graph stores, with CLI, REPL, JSON-NL sidecar and HTTP transports. |
| [`typedblite`](apps/cli/) | Interactive REPL, file runner (`--file`), and one-shot executor (`--exec`) for TypeQLite statements. |
| [`@typedblite/engine-host`](apps/engine-host/) (private) | The workbench's engine host: a NestJS CQRS app that runs statements in sessions, for the graph explorer, debugger and notebook (ADR-011). In progress: the core, and the CLI, REPL, sidecar, HTTP and MCP transports (HTTP loopback only, MCP read-only by default). |
| [`typedblite-sync-demo`](apps/sync-demo/) | Offline-first sync, shown end to end: a browser, a desktop app and an Android phone, each with its own TypeDBLite store, replicating through a TypeDBLite hub. Cut any link or stop the hub, and watch them converge. |
| [`typedblite-playground`](apps/playground/) | Try TypeQLite in a browser with nothing to install: the engine on WASM SQLite in a Web Worker, three examples, and a link that carries the whole program. `npm exec nx -- run playground:serve` |
| [`typedblite-workbench` (VS Code extension)](apps/vscode/) | The TypeQLite editor: diagnostics, cross-file navigation, hover, completion, rename, quick fixes, formatting and semantic highlighting, from a Langium language server that runs the language library unchanged (ADR-008). It also provides **TypeQLite notebooks**: a Markdown file whose `typeql` fences are cells that run on the engine host, against a store of the user's choice (ADR-012), and the **TypeQLite debugger**: step through a file's statements, stages and `match` steps, and break where its rows run out, in a fresh in-memory store (ADR-014). |

## Documentation

| | |
|---|---|
| [Getting started](docs/guides/getting-started.md) | From a fresh clone to your first schema and queries, in the CLI and in code |
| [Embedding the runtime](docs/guides/embedding-the-runtime.md) | The engine API: results, transactions, diagnostics, options |
| [The TypeQLite language](docs/guides/typeqlite-language.md) | What you can write, and what is not supported yet |
| [Replication and search](docs/guides/replication-and-search.md) | The change log, syncing stores, full-text search |
| [API reference](https://typedblite.dev/api/) | Every exported class, function and type of the libraries, generated from the TSDoc comments |
| [Contributing](CONTRIBUTING.md) | Setup, workflow, and the checks a change must pass |
| [All documentation](docs/README.md) | Including architecture and testing |

## TypeQLite language

TypeQLite 3.x implements the TypeQL subset that real production schemas and the TypeDB behavior specification require. The grammar lives at [libs/language/src/typeqlite.langium](libs/language/src/typeqlite.langium).

### Schema DDL

```typeql
define
  entity person, owns name @key, plays employment:employee;
  entity company, owns name @key, plays employment:employer;
  relation employment, relates employee, relates employer;
  attribute name, value string;
```

```typeql
define attribute email, value string; person owns email @card(0..1);
redefine person owns email @card(0..3);
```

```typeql
undefine owns email from person;
```

### Data DML

```typeql
insert $p isa person, has name "Alice";
```

```typeql
match $p isa person, has name $n;
select $n;
```

```typeql
match $p isa person, has name "Alice";
delete $p;
```

### Value types

`string`, `integer`, `long`, `double`, `decimal`, `boolean`, `date`, `datetime`, `datetime-tz`, `duration`

### Annotations

| Annotation | Effect |
|---|---|
| `@key`, `@unique` | Enforced: one owner per value. A key must also be held exactly once |
| `@abstract` | Enforced: the type cannot have instances of its own |
| `@regex` | Enforced on every write |
| `@independent` | Honored: the attribute survives without an owner |
| `@doc` | Retained, and readable with `get_doc(type)` |
| `@card(min..max)` | Shapes `fetch` and `update`; bounds other than a key's are not enforced on writes |
| `@range`, `@values`, `@distinct`, `@cascade`, `@meta` | Accepted; not enforced on writes |

Nothing is silently dropped: see [The TypeQLite language](docs/guides/typeqlite-language.md#annotations) for the measured detail.

## SQLite binding

The runtime depends on a `SqliteDatabase` interface rather than `node:sqlite` directly. `node-sqlite.ts` satisfies it for Node.js ≥ 22.16. A WASM SQLite binding running inside a Web Worker satisfies the same interface as long as it is synchronous within the worker. See [`libs/runtime/src/sqlite-database.ts`](libs/runtime/src/sqlite-database.ts) for the full contract.

## Replication

TypeDBLite includes a hub-and-spoke replication model (ADR-003):

- Every write appends to a **change log** (`ChangeLog`) with a CouchDB-style `generation-digest` revision (`@typedblite/content-revision`).
- The **hub** exposes a Server-Sent Events stream and a POST endpoint for incoming changes.
- **Spokes** subscribe and replicate bidirectionally or in one direction (`push` / `pull` / `duplex`).
- Identical edits applied independently on two nodes produce the same revision, so they converge without conflict.

See it working: the [sync demo](apps/sync-demo/) runs a browser, a desktop app and an Android phone against one hub (`npm exec nx -- run sync-demo:demo -- --fresh`). TypeDBLite runs in the browser on WASM SQLite through `@typedblite/runtime/wasm` ([ADR-009](docs/architecture/adr-009-typedblite-runs-in-the-browser-on-wasm-sqlite.md)).

## Conformance

The `typedblite-conformance` package vendors TypeDB's own behavior specification and runs every Cucumber scenario against the TypeDBLite runtime. The result is a report card — passes, failures, and declared deviations.

```bash
nx run typedblite-conformance:test
```

Intentional gaps are declared in [`libs/conformance/deviations.yaml`](libs/conformance/deviations.yaml) with an owner (an ADR number or defect record). Undeclared failures are plain failures.

## Development

```bash
# Build all packages
npm run build

# Run all test suites
npm run test

# Type-check all packages
npm run typecheck

# Build or test a single project
npm exec nx -- run typedblite-runtime:build
npm exec nx -- run typedblite-runtime:test
```

Nx project names: `typeqlite-language`, `content-revision`, `typedblite-runtime`, `typedblite-session`, `typedblite-node-host`, `engine-host`, `typedblite-conformance`, `typedblite` (the CLI), `typeqlite-vscode`, `sync-demo` and `playground`. Set `CI=true` to collect coverage into `coverage/`. **`npm run gate`** runs the whole check, from a clean tree: build, type-check, the tests with the 80% coverage floor, and the WASM, browser and VS Code suites. Run it before a pull request; CI then runs most of it on Linux, Windows and macOS. [Contributing](CONTRIBUTING.md) and [Testing](docs/development/testing.md) cover the rest.

## Test fixtures

Shared TypeQLite schemas used across multiple test suites live in [test-fixtures/schemas/](test-fixtures/schemas/). These are production-grade schemas exercising the full range of TypeQLite constructs: `@key`, relations with role players, multi-valued attributes, and complex match patterns.

## Architecture decisions

TypeDBLite-specific ADRs and standards live in [docs/](docs/):

| ADR | Title |
|---|---|
| [ADR-001](docs/architecture/adr-001-typedb-for-graph-persistence.md) | TypeDB for Graph Persistence |
| [ADR-002](docs/architecture/adr-002-typeql-engine-as-a-port.md) | TypeQL Engine as a Port |
| [ADR-003](docs/architecture/adr-003-typedblite-change-log-and-sync-as-a-port.md) | TypeDBLite Change Log and Sync as a Port |
| [ADR-004](docs/architecture/adr-004-typedblite-execution-diagnostics-as-a-returned-report.md) | TypeDBLite Execution Diagnostics as a Returned Report |
| [ADR-005](docs/architecture/adr-005-typedb-s-behaviour-specification-is-typedblite-s-conformance-oracle.md) | TypeDB's Behavior Specification is TypeDBLite's Conformance Oracle |
| [ADR-006](docs/architecture/adr-006-an-attribute-is-stored-once-per-type-and-value.md) | An Attribute Is Stored Once per Type and Value |
| [ADR-007](docs/architecture/adr-007-a-scenario-typedb-itself-fails-is-a-deviation.md) | A Scenario TypeDB Itself Fails Is a Deviation |
| [ADR-008](docs/architecture/adr-008-the-typeqlite-editor-is-a-langium-language-server-in-this-repository.md) | The TypeQLite Editor Is a Langium Language Server in This Repository |
| [ADR-009](docs/architecture/adr-009-typedblite-runs-in-the-browser-on-wasm-sqlite.md) | TypeDBLite Runs in the Browser on WASM SQLite |
| [ADR-010](docs/architecture/adr-010-the-markdown-preview-highlights-typeqlite-in-the-editor-s-colours.md) | The Markdown Preview Highlights TypeQLite Code Blocks as the Editor Does, in the Theme's Colors |
| [ADR-011](docs/architecture/adr-011-the-workbench-runs-typeqlite-in-a-separate-engine-host-process.md) | The Workbench Runs TypeQLite in a Separate Engine-Host Process |
| [ADR-012](docs/architecture/adr-012-the-notebook-is-a-markdown-file-run-on-the-engine-host.md) | The TypeQLite Notebook Is a Markdown File, Run on the Engine Host |
| [ADR-013](docs/architecture/adr-013-the-browser-notebook-runs-the-notebook-in-a-page.md) | The Browser Notebook Runs the Notebook in a Page, on WASM SQLite |
| [ADR-014](docs/architecture/adr-014-the-debugger-replays-a-recording-of-each-statement-from-the-engine-host.md) | The TypeQLite Debugger Replays a Recording of Each Statement, Made on the Engine Host |
| [ADR-015](docs/architecture/adr-015-the-document-and-graph-stores-live-in-this-repository.md) | The Document and Graph Stores Live in This Repository |
| [ADR-016](docs/architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md) | The Documentation Ingest Reads Front Matter into Both Stores |

**Standards:** [TypeDBLite Conformance Standard](docs/standards/governance/typedblite-conformance-standard.md) · [Multi-Phase Lifecycle Standard](docs/standards/governance/multi-phase-lifecycle-standard.md)

References in source code link to `docs/architecture/adr-NNN-*.md` using relative paths — they resolve to this repo's `docs/` tree.

## Special Thanks to TypeDB!

**TypeDBLite exists because of [TypeDB](https://typedb.com).** The data model, the query language and
the behavior that TypeDBLite implements are the work of [TypeDB Ltd](https://typedb.com) and the
TypeDB community.

Thank you to the team at TypeDB Ltd for an amazing product suite and ecosystem:
- a database whose type system makes modeling a domain a pleasure;
- a query language that reads like the domain it describes;
- tooling such as TypeDB Studio;
- and the generosity of publishing it all as open source.

**A special thank-you for the [TypeDB Behavior Specification](https://github.com/typedb/typedb-behaviour).**
Its Cucumber scenarios are an executable definition of how TypeDB behaves. TypeDBLite runs 1,756 of
them as its conformance suite, and is built and tested against them. Without that suite, this project
could not say how closely it matches TypeDB, and could not have got as close as it has.

| Created by TypeDB Ltd | What it is | Links | How TypeDBLite uses it |
|---|---|---|---|
| **TypeDB™** | The polymorphic database | [typedb.com](https://typedb.com) · [GitHub](https://github.com/typedb/typedb) | TypeDBLite reimplements its data model and behavior in TypeScript, over SQLite |
| **TypeQL™** | TypeDB's query language | [Reference](https://typedb.com/docs/typeql-reference/) · [GitHub](https://github.com/typedb/typeql) | TypeQLite is a dialect of TypeQL 3.x, and follows its syntax |
| **TypeDB Studio** | TypeDB's IDE | [Docs](https://typedb.com/docs/tools/studio) · [GitHub](https://github.com/typedb/typedb-studio) | The model for TypeDBLite's [graph explorer](docs/planning/workbench/graph-explorer/graph-explorer.feature.md) |
| **TypeDB Behavior Specification** | TypeDB's Cucumber conformance suite | [GitHub](https://github.com/typedb/typedb-behaviour) | Vendored unmodified in [`libs/conformance/spec/`](libs/conformance/spec/) as TypeDBLite's [conformance oracle](CONFORMANCE.md) |

**Trademarks.** TypeDB™ and TypeQL™ are trademarks of TypeDB Ltd. TypeDB Studio is a product of
TypeDB Ltd. These names are used here only to identify TypeDB Ltd's products, and to describe what
TypeDBLite is compatible with.

**Copyright.** TypeDB, TypeQL, TypeDB Studio and the TypeDB Behavior Specification are copyright
TypeDB Ltd and their contributors, and are published under the
[Mozilla Public License 2.0](https://mozilla.org/MPL/2.0/). The specification files in
[`libs/conformance/spec/`](libs/conformance/spec/) are TypeDB Ltd's work. They keep their original
license headers and [`LICENSE`](libs/conformance/spec/LICENSE).

**Independence.** TypeDBLite is an independent open-source project. It is not affiliated with,
sponsored by, or endorsed by TypeDB Ltd. For TypeDB itself, visit [typedb.com](https://typedb.com).

## License

[Mozilla Public License 2.0](LICENSE), the license TypeDB, TypeQL and TypeDB's behavior
specification are published under. The specification files vendored in
[`libs/conformance/spec/`](libs/conformance/spec/) are TypeDB's, under the same license, with their
headers intact.
