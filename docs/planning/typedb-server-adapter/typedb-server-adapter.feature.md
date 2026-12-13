---
kind: feature
status: in-progress
decided-by: [adr-019]
title: TypeDB Server Adapter (a TypeDB 3.x server behind the engine port)
feature: typedb-server-adapter
branch: feat/typedb-server-adapter
depends-on: []
---

# TypeDB Server Adapter — Feature Doc

> **Status:** ✅ Phase 00 complete (2026-12-12): [ADR-019](../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md)
> is accepted. ✅ Phase 01 complete (2026-12-13): the seven live-server checks ran against TypeDB 3.10.4, and
> `@typedblite/typedb-server` works outside transactions ([summary](phases/01-the-adapter/summary.md)). ✅ Phase 02
> complete (2026-12-13): transactions, the engine contract suite passing on both engines, and our own HTTP client in
> place of the driver ([summary](phases/02-transactions-and-contract/summary.md)). ✅ Phase 03 complete
> (2026-12-13): the graph, document and data stores run on a server, one write at a time per engine, and the stores'
> acceptance features pass on TypeDB 3.10.4 ([summary](phases/03-stores-on-a-server/summary.md)). ✅ Phase 04
> complete (2026-12-13): `@typedblite/typedb-server` is in the release with its guide, known limitations and ADR-002's
> amendment ([summary](phases/04-release-and-docs/summary.md)). **What is left is the founder's:** the release that
> publishes it.
> **Written:** 2026-12-12 against `main` at `e2d5c34` · **Branch (when started):** `feat/typedb-server-adapter`,
> from `main` · **Governed by:** [ADR-002](../../architecture/adr-002-typeql-engine-as-a-port.md) (the port) and
> [ADR-019](../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md).
>
> Request, 2026-12-12: *Can we connect to a TypeDB server with TypeDBLite? … Plan the adapter.*
>

## Process

Per the [Multi-Phase Lifecycle Standard](../../standards/governance/multi-phase-lifecycle-standard.md).
`feat/typedb-server-adapter` is cut from `main` when Phase 00 starts. Each phase branch,
`phase/typedb-server-adapter/<NN>-<slug>`, is cut from it and merges back into it. Each phase's checklist is
written when that phase starts. The open questions below are answered in Phase 00 and recorded in an ADR.

## Motivation

ADR-002 made the engine a port so that the stack stays **online-capable**: *"a TypeDB server reached over the
network remains injectable"*, and *"designing it out by omission is the failure this decision exists to
prevent."* The port exists and is exported (`EmbeddedDatabase` in `@typedblite/node-host`), but no adapter
for a server ships. Today the only code that speaks to TypeDB is the conformance oracle
(`libs/conformance/src/typedb-oracle.ts`), which is synchronous, test-only, deletes its database on close, and
numbers iids for the harness. It proves the HTTP API is reachable and the answer shapes are mappable; it is not
a product adapter.

The adapter lets an application written against `TypeDBLiteDatabase` (and the stores built on it) run against
a shared TypeDB 3.x server with **no change to its repositories**: the same TypeQLite, the same row readers,
the same callback transactions.

## What already exists — verify before relying on it

| Thing | Where | What it means here |
| ----- | ----- | ------------------ |
| The port | `libs/node-host/src/typedblite-database.ts`, `EmbeddedDatabase` | `define`, `execute`, `query`, `persist`, `close`, plus optional `transaction(work)`. Structural: anything with these methods is accepted as `TypeDBLiteDatabase.open({ engine })` |
| The default adapter | `libs/runtime/src/sqlite-engine.ts`, `SqliteEngine` | The shape to match: async over a sync interpreter, returns the execution report, `persist` a no-op, native `transaction`. Its `changeLog` is a capability of *that adapter*, deliberately not on the port: "a TypeDB server over the network has no change log and must not be asked for one" |
| The guarantees | ADR-002 Decision 3 | An adapter qualifies only if **the store** refuses a duplicate `@key` and a relation naming a non-existent role player |
| Guarantee tests | `libs/node-host/test/typedblite-database.engine.test.ts`, `…transaction.test.ts` | Written against the default engine only. They become the engine-agnostic contract suite (Phase 02) |
| The HTTP client | `libs/conformance/src/typedb-oracle.ts` | `/v1/signin` and bearer token (re-sign-in on 401), `/v1/databases/{name}`, `/v1/query` (one-shot, with `commit`), `/v1/transactions/open`, `/{id}/query`, `/{id}/commit`, `/{id}/close`; concept JSON → `TypeDBLiteValue`; TypeDB `TQL…` errors → `parseFailed` diagnostics |
| A server to test against | `libs/conformance/README.md` | `docker run … --restart always -p 8000:8000 typedb/typedb:3.10.4`, `TYPEDB_URL`, default `http://localhost:8000` |
| The official driver | npm `@typedb/driver-http` | TypeDB's TypeScript HTTP driver (Apache-2.0, no dependencies, ~85 kB). Stable `3.15.0`; `latest` is tagged `3.16.0-rc0` today, so pin a version, never `latest`. Transactions by id, one-shot queries, `TransactionOptions` (`transactionTimeoutMillis`, `schemaLockAcquireTimeoutMillis`), TLS root CA, bigint-safe JSON |
| A Node gRPC driver for 3.x | — | **None.** TypeDB's 3.x gRPC drivers are Python, Java, Rust, C and C#. TypeScript is HTTP only |
| Out of scope today | `docs/planning/workbench/engine-host/engine-host.feature.md` | "Connecting to a TypeDB server." This feature does not change that (ADR-019 D8) |

### 🔴 Who is actually behind the port

This is the finding the plan turns on. **Only `@typedblite/node-host` consumers go through the port.**

| Consumer | Reaches the engine through | A server adapter reaches it? |
| -------- | -------------------------- | ---------------------------- |
| An application's repositories on `TypeDBLiteDatabase` | The port | ✅ with no change |
| Graph store (`graph-store-infrastructure`) | The port; its runtime module already takes `engine` | ✅ with a config option |
| Document store (`document-store-infrastructure`) | Constructs `SqliteEngine` itself, because `search`, `compact` and `vacuum` read `engine.changeLog` | ⚠️ writes and reads yes; search and compaction no |
| Data store app (`apps/data-store`) | Composes the two stores | ⚠️ through the stores' options |
| `@typedblite/session` → CLI, engine host, notebook, debugger, graph explorer, playground | `TypeDBLiteInterpreter` **directly and synchronously**, not the port | ❌ not in this feature (ADR-019 D8) |
| Replication, change stream, full-text search | `SqliteEngine.changeLog` | ❌ a server has no change log (`sqlite-engine.ts`) |

## 🔴 The invariants every phase is bound by

1. **The port does not widen.** The adapter implements `EmbeddedDatabase` as it is. Anything only it can do
   (open a database, read the schema, health) is a capability of the adapter, reachable by whoever composed
   it, exactly as `SqliteEngine.changeLog` is.
2. **ADR-002 D3 is proven against a live server, not assumed.** A duplicate `@key` and a dangling role player
   are refused **by TypeDB**. No application-side check is added to make a test pass.
3. **ADR-002 D7 holds over the network.** Nothing the server refuses becomes a silent success. A TypeDB error
   is thrown with a structured diagnostic attached, the way the oracle already does. A timed-out or
   unreachable server is an error, never an empty answer.
4. **No transaction without atomicity.** `transaction(work)` runs on one TypeDB write transaction and commits
   or rolls back as a unit. If that cannot be guaranteed for some path, the method is left off and
   `TransactionsNotSupportedError` does the refusing (the port's own rule).
5. **The engine stays the default.** Nothing in `runtime`, `language`, `session` or `node-host` gains a
   dependency on the adapter or on the driver. The adapter depends on them, never the reverse.
6. **No secret in a log or an error.** Passwords and tokens never appear in a thrown message, a diagnostic or
   a test snapshot.

## Design

### Where it lives

A new published library, **`libs/typedb-server`** → npm **`@typedblite/typedb-server`** (Nx project
`typedblite-typedb-server`). Name is open question 1.

```mermaid
flowchart LR
  app["an application / graph-store / data-store"] --> nodehost["@typedblite/node-host<br/>(the port)"]
  app -. "engine: await TypeDBServerEngine.connect(…)" .-> server["@typedblite/typedb-server"]
  server -->|"type-only: EmbeddedDatabase, TypeDBLiteRow"| nodehost
  server -->|"DiagnosticCode, attachDiagnostic"| runtime["@typedblite/runtime"]
  server --> driver["@typedb/driver-http<br/>(pinned)"]
  nodehost --> runtime
```

- **Dependency rule:** the adapter depends on `node-host` (types only) and `runtime` (diagnostic codes and
  `attachDiagnostic`, already a transitive dependency of every port user). Nothing depends on it except a
  composition root that chooses it. No NestJS (AGENTS.md's fence holds).
- **Published, in lockstep:** added to `tools/publishable.mjs` and `release.projects` in `nx.json`
  (17 → 18 packages), with a `files` allowlist, entry points that name every export, and a
  `public-api.test.ts` that pins them.
- **Node only for v1**, like `node-host`. The driver uses `fetch`, so a browser build is possible later but
  needs CORS and credential handling that this feature does not take on.

### Driver: HTTP, through the official driver

| Option | For | Against |
| ------ | --- | ------- |
| **`@typedb/driver-http`** (recommended) | TypeDB's own, maintained with the server, Apache-2.0, no deps; TLS root CA, translated addresses, bigint-safe JSON, transaction options | A third-party dependency whose `latest` tag points at an RC; its versioning tracks TypeDB's |
| Own `fetch` client, lifted from the oracle | No dependency; ~200 lines we already understand | We own sign-in, retries, TLS, bigint and every API change |
| gRPC | Lower latency, streaming | No Node driver exists for TypeDB 3.x; we would generate from protos and own it. Ruled out |

Recommendation: the official driver, **pinned to an exact stable version**, wrapped behind a small internal
`TypeDbClient` interface so a fallback to our own client is a one-file change if the driver churns. The
conformance oracle keeps its own synchronous client: it must stay sync, and it is test-only.

### Configuration and auth

```ts
const engine = await TypeDBServerEngine.connect({
  address: 'https://typedb.example.com:8000',   // or addresses[], or translated addresses
  database: 'reading-list',
  username: process.env.TYPEDB_USERNAME,
  password: process.env.TYPEDB_PASSWORD,
  tls: { rootCAPath: '…' },                      // optional
  createDatabase: 'if-missing',                  // 'if-missing' | 'never'
  transactionTimeoutMs: 60_000,                  // passed as transactionTimeoutMillis
  requestTimeoutMs: 30_000,
});
const db = await TypeDBLiteDatabase.open({ name: 'reading-list', engine });
```

- An **async factory**, because signing in and creating or checking the database are network calls and the
  port's opener cannot await a constructor. The engine is connected and its database exists by the time it is
  handed to `open`.
- `createDatabase: 'if-missing'` is the default for parity with a local file store; `'never'` for a shared
  production server where a typo in a name should fail, not create a stray database.
- The token is renewed on a `401` once per request, as the oracle does. Credentials are held only in the
  driver.
- Composition roots that read config (data-store, later the CLI) take `TYPEDB_URL`, `TYPEDB_USERNAME`,
  `TYPEDB_PASSWORD`, `TYPEDB_DATABASE`, matching the variable the oracle already uses.

### How the five methods map

| Port method | Outside `transaction` | Inside `transaction(work)` |
| ----------- | --------------------- | -------------------------- |
| `define(schema)` | One-shot **schema** transaction, committed | Not reachable: the port's transaction handle has only `execute` and `query` |
| `execute(query)` | One-shot **write** transaction, committed. Returns `{ diagnostics, rows, documents }` | `query` on the open write transaction |
| `query(query)` | One-shot **read** transaction. Returns `{ rows, documents? }` | `query` on the open write transaction (sees its own writes) |
| `persist()` | No-op: the server committed already | No-op |
| `close()` | Closes any open transaction, signs out if the API allows. **Never deletes the database** (the oracle does; this must not) | — |
| `transaction(work)` | Open a **write** transaction; run `work`; commit if it resolves; `close` (rollback) if it throws or the commit fails; rethrow the same error | Nested refused by `TypeDBLiteDatabase` already |

- **Serialization:** `TypeDBLiteDatabase` already serializes transactions per handle and refuses re-entry, so
  the adapter keeps one current transaction id. Concurrency across handles is TypeDB's to arbitrate
  (optimistic write transactions); a commit conflict is thrown as a diagnostic error, never retried silently.
- **Timeout:** a long `work` can outlive TypeDB's transaction timeout. The adapter passes
  `transactionTimeoutMs` and reports the server's timeout as its own error code, so a caller can tell it from a
  constraint refusal.

### Answer shapes

TypeDB's HTTP answers are `ok`, `conceptRows` (`data` maps variable → concept JSON) or `conceptDocuments`.

- **Rows.** Each concept becomes a cell that satisfies what `rowString`, `rowNumber`, `requiredRow*` and the
  repositories read: `asString`, `asInteger`, `asDouble`, `isEntity`/`isRelation`/`isAttribute`/`isValue`/
  `isType`, `type`, `label`, `iidHex`, `toString`. Open question 3 is whether that cell is the runtime's
  `TypeDBLiteValue` (as the oracle does) or the adapter's own class.
  - 🔴 **iids.** TypeDB's iids are hex strings; `TypeDBLiteValue.iid` is a number. The oracle numbers them per
    engine, which is fine for a harness and wrong for a product: a number is meaningless in another process
    and cannot be sent back as `$x iid 0x…`. Recommendation: the adapter's own cell, whose `iidHex` is TypeDB's
    real iid and whose numeric `iid` throws. The graph and document repositories never read `iid` (they key
    on `@key` values), which Phase 01 confirms with a search.
  - **Values.** TypeDB answers typed JSON (`integer` may be a `bigint` past 2^53, `decimal`, `datetime-tz`,
    `duration`). They are rendered to the same text TypeDBLite's cells hold, so `asString` and `rowNumber`
    give the same answer on both engines for the same data. A golden test per value type pins this.
- **Documents.** `conceptDocuments` pass through as `documents`, as `SqliteEngine` returns them.
- **Diagnostics.** TypeDBLite returns execution facts (ADR-004) such as `wrote` and `projected`. The server
  has none. The adapter returns the same fact codes with `source: 'typedb'` (as the oracle does), and an empty
  list where TypeDBLite's fact has no server equivalent. Open question 5.
- **Errors.** Every TypeDB error becomes an `Error` with a diagnostic attached: `TQL…` → `parseFailed`,
  anything else `typedb.<code>`. 🔴 `isUniqueConstraintViolation` matches
  `[CNT9] Constraint '@unique' has been violated` and the attribute name. Phase 01 records TypeDB 3.x's real
  message for a duplicate `@key`. If it differs, the adapter does **not** rewrite TypeDB's message; the
  detector learns the second form, with a test for each engine.

### How the ADR-002 guarantees are proven

1. **An engine contract suite** (Phase 02). The guarantee and transaction specs in `libs/node-host/test/` are
   lifted into `describeEnginePort(name, openEngine)`, exported from a test-support module of `node-host`
   (not public API). It covers: insert and read back; duplicate `@key` refused **by the store**; a relation
   with a player that does not exist refused; nothing matched answers no rows rather than throwing; a
   transaction commits as a unit and rolls back on throw; a refused statement inside a transaction rolls the
   whole transaction back; `persist` is safe to call; close then reopen finds the data.
2. **Run against both engines.** `SqliteEngine` on every run, as today. The TypeDB adapter when
   `TYPEDB_URL` is set: a new target `typedblite-typedb-server:test-server`, never part of the routine `test`
   (the same rule as `test-oracle`). Its file is excluded from the coverage floor by name, which AGENTS.md
   allows for code that only runs against a live TypeDB.
3. **CI.** A manual (`workflow_dispatch`) job with `typedb/typedb:<pinned>` as a service container. Open
   question 6 is whether it also runs on a schedule.
4. **The stores' acceptance features** (`libs/acceptance`) run once against the graph store on a server, to
   show a real bounded context works unchanged.
5. **Conformance is not claimed.** The adapter runs TypeDB itself, so the report card does not apply to it.
   What is proven is that TypeDBLite's *consumers* behave the same on both engines.

### 🔴 Behavior that differs on a server

Written into the ADR and the guide, because a caller moving a store to a server meets these:

- **`@key` scope.** TypeDBLite's key is unique per *attribute type* across every owner; TypeDB's is per owning
  type and **mandatory**. Schemas written for TypeDBLite (the graph store's `owning-graph-id` workaround)
  still work; a write that omits a key attribute is refused on TypeDB and not on TypeDBLite.
- **Deleting a role player.** TypeDBLite refuses deleting a thing that still plays a role; TypeDB removes it
  from the relation, and cleans up a relation left with no players (TypeDB's spec, `delete.feature`).
- **`plays`/`relates` and `@card`, `@range`, `@values`.** TypeDB enforces them; TypeDBLite does not yet. A
  write accepted locally can be refused on the server. That is the stricter engine being right.
- **`define` on every open.** `openSchemaDatabase` applies the schema each time a store opens. TypeDB's `define`
  is idempotent, so an unchanged schema is accepted; a live run confirms it for the stores' schemas.
- 🔴 **10,000 answers by default.** TypeDB's `answerCountLimit` cuts a read at 10,000 rows unless lifted, and the
  graph store reads whole graphs in one query. The adapter lifts it on every read and throws on a truncated answer
  (ADR-019 D10).
- 🔴 **Errors at commit.** A missing key, or two keys on one instance, fail when the transaction commits, not at the
  query. Inside `transaction(work)` the error comes from `transaction` itself (ADR-019 D11).
- **TypeQLite-only syntax.** Anything TypeDBLite accepts that TypeQL does not is refused by the server. The
  dialect is documented as a subset of TypeQL 3.x, so this should be empty; the contract suite and the
  store schemas are the check.
- **Latency.** Every call is a round trip. `oracle-bench` already measures it; the guide quotes it rather than
  promises.

### What consumers lose or need

| Consumer | On a server |
| -------- | ----------- |
| Application repositories on `TypeDBLiteDatabase` | Work unchanged. Lose nothing the port offered |
| Graph store | `GraphStoreRuntimeOptions.engine` already exists; data-store passes the server engine through |
| Document store | Writes and reads work. **`search`, `compact` and `vacuum` need the change log.** Recommendation: the runtime module accepts an engine and the repository refuses those three by name ("full-text search needs a TypeDBLite store") rather than returning no hits. Alternatives in open question 7 |
| Data store app | A `--engine typedb` option (and the env vars above) for the graph store, and for the document store once question 7 is settled |
| Replication, change stream, sync demo | Not available. A server *is* the shared store, so a spoke syncs to it by talking to it, not by replicating a log |
| CLI, engine host, notebook, debugger, explorer | Stay local (ADR-019 D8, see Deferred) |

## Goals

- A TypeDB 3.x server is a working engine behind `TypeDBLiteDatabase`, with transactions.
- ADR-002 D3's two guarantees are proven against a live server by the same suite that proves them locally.
- The graph store, and the document store without search, run on a server with a configuration change.
- What differs on a server is written down, not discovered.

## Definition of done

- [ ] `@typedblite/typedb-server` published at the lockstep version, with its README, API reference and a
      section in [Embedding the runtime](../../guides/embedding-the-runtime.md). *Ready in Phase 04: in the release,
      README, API reference and the [section](../../guides/embedding-the-runtime.md#on-a-typedb-server). Publishing is
      the next release's, which the founder starts.*
- [x] The engine contract suite passes on `SqliteEngine` in every run, and on the adapter against the pinned
      TypeDB in `test-server` and the manual CI job. *Phase 02 and 03: 27 of 27 on TypeDB 3.10.4.*
- [x] A graph store's acceptance features pass against a server. *Phase 03: both stores, 87 of 87.*
- [x] The new ADR is accepted, ADR-002 gains a "first network adapter" amendment, and
      [Known limitations](../../guides/known-limitations.md) lists the server differences. *Phase 04.*
- [x] `check-packages`, `check-api` and `clean-room` pass with 18 packages (Phase 04); build, typecheck and test are
      green from a fresh clone for what each phase touched. The whole `npm run gate` runs in CI by hand.

## Out of scope

- A server adapter for the session layer, the CLI, the engine host and the editor (founder, 2026-12-12,
  ADR-019 D8; a feature of its own if wanted later).
- Replication, change log, full-text search or compaction on a server.
- TypeDB 2.x, and TypeDB Cloud features beyond address, TLS and credentials.
- A browser build of the adapter.
- Changing any answer TypeDBLite's own engine gives.

## Open questions for Phase 00

**All nine were answered on 2026-12-12 by the decision of the same number in
[ADR-019](../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md)** (D1 to D9), which
also adds D10 (lift TypeDB's 10,000-answer default) and D11 (errors raised at commit). **D8 was answered by the
founder on 2026-12-12: the CLI and the Workbench stay local**, so Phase 05 left this plan for the Deferred section.
The founder accepted the others as written the same day. The text below is kept as asked.

1. **Name.** `@typedblite/typedb-server`, `@typedblite/engine-typedb`, or `@typedblite/remote`?
2. **Driver.** Official `@typedb/driver-http` pinned (recommended), or our own client from the oracle?
3. **Cells.** The adapter's own cell class with TypeDB's real hex iid (recommended), or the runtime's
   `TypeDBLiteValue` with numbered iids (what the oracle does)?
4. **Database creation.** Default `'if-missing'` (parity with a local file) or `'never'` (safer on shared
   servers)?
5. **Diagnostics.** Synthesize TypeDBLite's execution-fact codes with `source: 'typedb'`, or return none?
6. **CI.** The live-server job manual only, or also nightly?
7. **Document store on a server.** Refuse search by name (recommended), keep the document store SQLite-only,
   or index on the side (out of scope here)?
8. **Phase 05.** Do you want the CLI and the Workbench able to open a server at all? That reverses
   "Connecting to a TypeDB server" in the engine host's out-of-scope list, needs an async engine seam in
   `@typedblite/session`, and the debugger (step recording) and schema snapshot cannot work the same way.
9. **Which TypeDB version is supported**, and how it moves: pin 3.10.4 (what the oracle uses) or the
   driver's current stable?

## How this gets proven

**Unit, with no server.** The concept-JSON → cell mapping, value rendering, error → diagnostic mapping, and
the transaction state machine, against a recorded-response stub of the driver. These carry the coverage floor.

**Against a live server.** The engine contract suite and the graph store's acceptance features, under
`TYPEDB_URL`, in `test-server` and the manual CI job.

**Through a consumer.** The data store started with `--engine typedb` answers the same operations as with
SQLite for a fixed fixture.

## Phase Plan

| # | Phase | Status | Summary |
| - | ----- | ------ | ------- |
| 00 | [Scope and the ADR: answer the open questions, record TypeDB 3.x's real behavior for the differences above](phases/00-scope-and-adr/summary.md) | Complete | [summary](phases/00-scope-and-adr/summary.md) |
| 01 | [The adapter: the manual CI job and the live-server checks first, then package, connect, the five methods, answer and error mapping, unit specs](phases/01-the-adapter/summary.md) | Complete | [summary](phases/01-the-adapter/summary.md) |
| 02 | [Transactions and the engine contract suite on both engines; the `test-server` target, run by Phase 01's manual CI job](phases/02-transactions-and-contract/summary.md) | Complete | [summary](phases/02-transactions-and-contract/summary.md) |
| 03 | [Consumers: graph and document store options, data store `--engine typedb`, acceptance against a server](phases/03-stores-on-a-server/summary.md) | Complete | [summary](phases/03-stores-on-a-server/summary.md) |
| 04 | [Release and docs: publishable list, README, guide sections, known limitations, ADR-002 amendment](phases/04-release-and-docs/summary.md) | Complete | [summary](phases/04-release-and-docs/summary.md) |

## Phase Intent

This is a forward plan. Each phase's checklist is written when that phase starts.

**00 — Scope and the ADR.** Answer questions 1–9. Start the pinned TypeDB in Docker and record, by running
them, TypeDB's messages and behavior for: a duplicate `@key`, a missing mandatory key, deleting a role player,
re-defining an unchanged schema, a commit conflict, a transaction timeout. Check that the graph and document
store schemas and every query their repositories send are accepted by TypeDB unchanged. Write the ADR.
*Closed 2026-12-12 without the live runs: no server could be reached there, and the founder moved them to 01.*

**01 — The adapter.** First, the manual CI workflow with a TypeDB `3.10.4` service container, and the seven
live-server checks run in it (moved from 00). Then scaffold the library with the Nx generator. `TypeDBServerEngine.connect`, the five
methods outside a transaction, the cell class, value rendering, error mapping, `close` that never deletes.
Unit specs on a stubbed driver. No live server needed to pass `test`.

**02 — Transactions and the contract suite.** `transaction(work)` on one write transaction. Lift the node-host
guarantee specs into `describeEnginePort`; run them on `SqliteEngine` always and on the adapter under
`TYPEDB_URL`. Add `test-server`, run by Phase 01's manual CI workflow.

**03 — Consumers.** Graph store runtime module and data store take the server engine; document store takes it
with search, compaction and vacuum refused by name (or as question 7 decides). Run the graph store's acceptance
features against a server.

**04 — Release and docs.** Add the package to `tools/publishable.mjs` and `nx.json`, pin its public API, write
the README and guide sections, list the differences in Known limitations, amend ADR-002, update `AGENTS.md`'s
layout and dependency graph.

~~**05 — (Optional) The session layer.**~~ Removed 2026-12-12 (ADR-019 D8); kept for the record. Only if question 8 is yes. Today `Session` holds a
`TypeDBLiteInterpreter` and calls it synchronously; a server needs `Session` over an async engine
interface. The debugger, `session.restart` on a file, and `schema.get` (which reads the interpreter's schema
snapshot) each need their own answer. This phase amends ADR-011 and would likely become its own feature.

## Deferred

Anything a phase defers is recorded here, not only in a commit message.

- **Phase 00's seven live-server checks** (founder, 2026-12-12). No TypeDB server could be reached where Phase 00 ran;
  they are the first items of [Phase 01's checklist](phases/01-the-adapter/checklist.md). Ran 2026-12-13; recorded.
- **To Phase 03, from Phase 01's checks:** the document store schema gains `@card(0..)` on `doc-tag`, `doc-facet` and
  `node-facet` (TypeDB's `owns` defaults to `@card(0..1)`); and the stores' answer to a `@key` duplicated by two
  concurrent writers on a server, which TypeDB lets both commit (ADR-019, Consequences). Done 2026-12-13: `@card(0..)`
  on all three, and writes serialized within a process (founder's choice; one writer per database, ADR-019 amended).
- **To Phase 04, from Phase 03:** move `@typedblite/typedb-server` from the data store's development dependencies to
  its dependencies once it is published (until then the data store loads it only when asked). Done 2026-12-13: a
  dependency at the bundle's version, still imported only for `--engine typedb`.
- **After Phase 04, the founder's:** the release that publishes the adapter, with its first publish by a token and a
  trusted publisher after it ([Releasing](../../development/releasing.md)).
- **A change log over a proxied TypeDB** ([issue 213](https://github.com/typedblite/typedblite/issues/213)): a NestJS
  proxy in front of TypeDB that keeps a change log and serves hub-and-spoke sync. A separate feature; it would need an
  ADR amending ADR-019's "no replication on a server".
- **To Phase 02, from Phase 01's checks:** whether to keep `@typedb/driver-http` 3.10.0, which loses integers past
  2^53, or replace it with our own client behind `TypeDbClient` (ADR-019 D2). Decided 2026-12-13 (founder): our own
  client, in Phase 02; ADR-019 D2 and D9 amended.

- **The CLI, the engine host and the Workbench on a server** (founder, 2026-12-12, ADR-019 D8). A feature of its own if
  wanted: an async engine seam in `@typedblite/session`, and answers for the debugger's recordings and `schema.get`.
  The engine host's out-of-scope line stays as it is.

## Key Documents

- [ADR-001](../../architecture/adr-001-typedb-for-graph-persistence.md), amended by ADR-002
- [ADR-002](../../architecture/adr-002-typeql-engine-as-a-port.md): the port and the guarantees
- [ADR-003](../../architecture/adr-003-typedblite-change-log-and-sync-as-a-port.md): why replication stays local
- [ADR-004](../../architecture/adr-004-typedblite-execution-diagnostics-as-a-returned-report.md): the report the adapter imitates
- [ADR-005](../../architecture/adr-005-typedb-s-behaviour-specification-is-typedblite-s-conformance-oracle.md) and the oracle in `libs/conformance`
- [ADR-011](../../architecture/adr-011-the-workbench-runs-typeqlite-in-a-separate-engine-host-process.md): the engine host, untouched (ADR-019 D8)
- [TypeDB TypeScript HTTP driver reference](https://typedb.com/docs/reference/typedb-http-drivers/typescript/)
- [TypeDB drivers](https://typedb.com/docs/home/install/drivers)
