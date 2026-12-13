---
kind: adr
status: accepted
date: 2026-12-12
decision-owners: [Founder, TypeDBLite maintainers]
extends: [adr-002]
---

# ADR-019: A TypeDB server is an engine adapter, reached over HTTP through TypeDB's own driver

- **Status:** Accepted on 2026-12-12, in Phase 00 of the
  [TypeDB server adapter](../planning/typedb-server-adapter/typedb-server-adapter.feature.md) feature. D1 to D9 answer
  the feature's open questions 1 to 9 in order; D10 and D11 follow from Phase 00's findings. D8 is the founder's
  answer, and the founder accepted the others as written, both on 2026-12-12. The live-server checks below moved
  to Phase 01 (founder, 2026-12-12) and ran there on 2026-12-13 against TypeDB 3.10.4. None changes a decision;
  three correct a detail (D2's `bigint`, D10's `null`, the document store schema), and one adds a consequence
  (concurrent duplicate keys). **Amended 2026-12-13 in Phase 02:** the founder chose our own HTTP client over the
  driver, which changes D2 and D9 (see [Amendment, Phase 02](#amendment-phase-02-our-own-client)).
- **Date:** 2026-12-12
- **Decision owners:** Founder; TypeDBLite maintainers
- **Extends:** [ADR-002](adr-002-typeql-engine-as-a-port.md): its port gains its first network adapter, and its
  guarantees (Decision 3) are the adapter's acceptance test.
- **Feature:** [typedb-server-adapter](../planning/typedb-server-adapter/typedb-server-adapter.feature.md)

---

## Context

ADR-002 made the TypeQL engine a port so that "a TypeDB server reached over the network remains injectable". The
port is `EmbeddedDatabase` in `@typedblite/node-host`: `define`, `execute`, `query`, `persist`, `close`, and an
optional `transaction(work)`. The only code that talks to a TypeDB server today is the conformance oracle
(`libs/conformance/src/typedb-oracle.ts`), which is synchronous, test-only, numbers iids for its harness and deletes
its database on close.

What Phase 00 found, by reading the code, TypeDB's HTTP API reference and the vendored TypeDB behavior spec
(`libs/conformance/spec/`, surveyed against TypeDB 3.10.4):

1. **Only `node-host` consumers go through the port.** `@typedblite/session`, and so the CLI, the engine host, the
   notebook, the debugger and the explorer, hold a `TypeDBLiteInterpreter` and call it synchronously. The document
   store constructs `SqliteEngine` itself because `search`, `compact` and `vacuum` read its change log.
2. **TypeScript reaches TypeDB 3.x over HTTP only.** TypeDB's 3.x gRPC drivers are Python, Java, Rust, C and C#.
   The TypeScript driver is `@typedb/driver-http` (Apache-2.0, no dependencies). Versions `3.10.0` to `3.15.0` are
   published; `latest` currently points at `3.16.0-rc0`.
3. 🔴 **A read answers at most 10,000 rows unless told otherwise.** The HTTP API's `answerCountLimit` query option
   defaults to 10,000. The graph store reads a whole graph's nodes and edges in one query and pages them in
   JavaScript (`nodesOf`, `edgesOf`), so on a server a graph of more than 10,000 nodes would come back short.
   That is the silent success ADR-002 Decision 7 forbids.
4. 🔴 **Some constraint violations are raised at commit, not at the query.** The spec's
   "when a type has a key, attempting to insert it without that key attribute errors on commit" and
   "inserting two distinct values of the same key attribute on a instance errors" both fail at
   `transaction commits; fails`. A duplicate key across two instances fails at the query.
5. **Deleting a role player removes it from its relations, and a relation left with no players is cleaned up**
   (spec: "when all instances that play roles in a relation are deleted, the relation instance gets cleaned up").
   ADR-002 recorded that TypeDBLite refuses that delete instead.
6. **`define` is idempotent** (TypeDB's define reference), so `openSchemaDatabase` re-applying an unchanged schema
   on every open is accepted. A conflicting definition fails and nothing is kept.
7. **Write transactions are snapshot-isolated and may fail on commit.** A schema transaction is exclusive against
   writes. A transaction closes itself, unsaved, after `transactionTimeoutMillis` (default 5 minutes).

What was **not** measured, because no TypeDB server was reachable from where Phase 00 ran, is listed under
[Checks left for a live server](#checks-left-for-a-live-server). None of them changes a decision below; each changes
a detail of Phase 01.

## Decisions

### D1. The package is `@typedblite/typedb-server`

A new published library, `libs/typedb-server`, Nx project `typedblite-typedb-server`, released in lockstep with the
other seventeen. The name says what it connects to. `engine-typedb` reads as "TypeDB's engine", and `remote` hides
which server.

It depends on `@typedblite/node-host` for the port's types only, on `@typedblite/runtime` for `DiagnosticCode` and
`attachDiagnostic`, and on the driver. **Nothing depends on it** except a composition root that chooses it. No
NestJS. Node only, like `node-host`.

### D2. HTTP, through `@typedb/driver-http`, pinned to an exact version

> **Amended 2026-12-13 (Phase 02): replaced by our own client.** See
> [Amendment, Phase 02](#amendment-phase-02-our-own-client). The text below is the decision as first accepted.

The official driver, pinned exactly (never a range, never `latest`), wrapped by a small internal `TypeDbClient`
interface so replacing it with our own client is one file. Reasons: TypeDB maintains it with the server; it
already handles TLS roots, translated addresses for a cluster, and integers past 2^53 as `bigint`. gRPC is ruled
out: there is no Node driver for 3.x. The conformance oracle keeps its own synchronous client, because it must stay
synchronous and is test-only.

### D3. The adapter answers its own cells, with TypeDB's real iid

Each concept becomes an adapter-owned cell that has what `rowString`, `rowNumber`, `requiredRow*` and the stores
read: `asString`, `asInteger`, `asDouble`, the `is*` tests, `type`, `label`, `iidHex` and `toString`. Its `iidHex`
is TypeDB's own iid, so `$x iid 0x…` round-trips. Its numeric `iid` **throws**: a number made up per process is
meaningless to the server, and the oracle's numbering is right for a harness only. No store reads `iid`; they key
on `@key` values (checked: neither repository mentions `iid` except to say it never uses it).

Values are rendered to the same text TypeDBLite's cells hold, so `rowString` and `rowNumber` give one answer on
both engines for the same data. A golden spec per value type pins it.

### D4. A database is created only when the caller says so

`connect({ …, createDatabase })` takes `'if-missing'` or `'never'`, and **the default is `'never'`**. A server is
shared: a mistyped name that quietly creates an empty database answers every read with no rows, which looks like
success. A composition root that owns its database (the data store in a project, a test) passes `'if-missing'`.
This differs from a local file store on purpose.

### D5. The adapter reports TypeDBLite's execution facts, marked as TypeDB's

`execute` and `query` return the same fact codes the runtime does (`wrote`, `projected`), with `source: 'typedb'`,
as the oracle already does. A consumer that reads facts behaves the same on both engines. A TypeDB `warning` in an
answer becomes a Warning-severity diagnostic. Errors are thrown with a diagnostic attached: `TQL…` codes as
`parseFailed`, anything else as `typedb.<code>`. Credentials and tokens never appear in a message.

### D6. The live-server suite runs by hand, and nightly once consumers use it

A `test-server` target, never part of `test`, runs the engine contract suite against `TYPEDB_URL`. CI runs it in a
`workflow_dispatch` job with TypeDB as a service container. It becomes nightly in Phase 03, when the graph store
depends on it working.

### D7. The document store runs on a server without search, compaction or vacuum, and refuses them by name

Its runtime module accepts an engine. With an engine that has no change log, `search`, `compact` and `vacuum` throw
a named error ("full-text search needs a TypeDBLite store") instead of answering no hits. Keeping the document
store SQLite-only would leave the data store half on a server for no gain; indexing on the side is a feature of its
own.

### D8. The CLI and the Workbench stay local in this feature

**Decided by the founder, 2026-12-12** ("Keep them local"): this feature does not connect the session layer to a server, and the engine host keeps
"Connecting to a TypeDB server" out of scope. Phase 05 is removed from this feature's plan and becomes a feature of
its own if it is wanted later. Reasons: `Session` runs the interpreter synchronously, so a server needs a new async engine
seam under every Workbench feature; the debugger replays a step recording the runtime makes, which a server cannot
make; `schema.get` reads the interpreter's schema snapshot. Each needs its own answer, and none blocks an
application or a store from using a server now.

### D9. Support follows the oracle: TypeDB 3.10.4 with driver 3.10.0, raised together

> **Amended 2026-12-13 (Phase 02):** there is no driver pin any more. Raising the server version moves the oracle and
> the CI service container together and re-runs the contract suite.

The adapter is tested against the TypeDB version the conformance survey and the oracle use, 3.10.4, with the
matching driver, 3.10.0. Raising the server version is one change that moves the oracle, the CI service container
and the driver pin together, and re-runs the contract suite.

### D10. Every read lifts TypeDB's answer limit, and a truncated answer is an error

(Follows from finding 3.) The adapter sets `answerCountLimit` on every query so a read is never cut at 10,000
rows. If the server still reports a truncation (a `warning`, or a limit it cannot lift), the call throws rather than
returning the rows it has. A consumer that wants fewer rows says `limit` in TypeQL.

### D11. A commit failure is the transaction's error, and constraint detection reads both engines' messages

(Follows from finding 4.) Inside `transaction(work)`, a constraint TypeDB checks at commit is thrown by
`transaction` itself, after `work` resolved; `TypeDBLiteDatabase` already rethrows a failed commit. Outside a
transaction, the one-shot write commits in the same call, so the error is the call's. `isUniqueConstraintViolation`
learns TypeDB's own message for a duplicate `@key` (recorded in Phase 01) beside TypeDBLite's, with a spec for each.
The adapter never rewrites TypeDB's message to look like TypeDBLite's.

## Consequences

### Positive

- ADR-002's promise is kept with working code: an application or store moves to a shared TypeDB by passing an
  engine, with no change to its repositories.
- ADR-002 Decision 3 is proven against TypeDB itself by the same suite that proves it locally.
- The engine port's second real adapter tests the port: anything the stores quietly assumed about SQLite shows up.

### Negative / Constraints

- 🔴 **A store on a server can refuse what a local store accepts**: a missing key, `@card`, `@range`, `@values`,
  wrong-typed role players. That is the stricter engine being right, and the guide says so.
- 🔴 **A `@key` is not unique across concurrent writes on a server.** Measured in Phase 01: two write
  transactions that insert the same key value both commit, and the database then holds two owners of it. Locally,
  TypeDBLite serializes transactions, so the second is refused. A store that relies on `@key` for uniqueness (both
  stores do, for their ids) can be given a duplicate by two writers racing on one server. Phase 02's contract suite
  records it; how the stores answer it is Phase 03's. **Answered in Phase 03** (amendment below): one engine runs
  one write at a time, so within a process the second writer is refused; two processes on one database can still
  race, so the guide says one writer per database.
- 🔴 **Deleting a role player behaves differently** (finding 5). A store that relies on the local refusal loses it
  on a server.
- **No replication, change stream or full-text search on a server.** A server is itself the shared store.
- **Every call is a network round trip.** `oracle-bench` measures it; the guide quotes it rather than promising it.
- **A third-party dependency** on TypeDB's release cadence, contained by D2's wrapper and exact pin.

## Checks left for a live server

No TypeDB server could be reached where Phase 00 ran, so the founder moved these to Phase 01 on 2026-12-12. Phase 01
brings forward D6's manual CI job (TypeDB `3.10.4` as a service container) and runs them there before the adapter is
written; each result goes into Phase 01's checklist.

| Check | Changes | Result (TypeDB 3.10.4, Phase 01, 2026-12-13) |
| ----- | ------- | ------------------------------------------- |
| TypeDB's exact error code and message for a duplicate `@key`, a missing key, two keys on one instance | D11's detector | Duplicate: 400 `CNT9` at the query, "[CNT9] Constraint '@unique' has been violated: there is a conflict for value …"; `isUniqueConstraintViolation` already matches it. Missing or two keys: 400 `CNT5` `@card(1..1)` at commit. A failed query closes its transaction. |
| How to lift `answerCountLimit` (a large number, or `null`) and what a truncated answer carries | D10 | A number lifts it (`Number.MAX_SAFE_INTEGER` works); `null` does **not**. A cut answer is HTTP 206 with a `warning` "… results limit (10000) exceeded …"; writes are cut at 50 rows. |
| What `commit: true` on `/v1/query` does for a read and for a write that fails at commit | The one-shot path | A read answers normally. A write failing at commit answers 400 `CNT5` and keeps nothing. |
| A commit conflict between two write transactions: its status and code | The error mapping | 400 `STC2` "isolation conflict". 🔴 Two transactions inserting the same `@key` value both commit. |
| A transaction past `transactionTimeoutMillis`: its status and code | The error mapping | 404 `TSV12` "no open transaction", the same as an unknown transaction id; nothing kept. |
| The graph and document store schemas, and every query their repositories send, accepted unchanged | Phase 03 scope | The graph store, yes. The document store needs `@card(0..)` on `doc-tag`, `doc-facet` and `node-facet`: TypeDB's `owns` defaults to `@card(0..1)`. |
| Re-defining the store schemas on reopen is accepted (expected from finding 6) | `openSchemaDatabase` on a server | Accepted, with data stored. |

The full results, and the value text the cells render, are in
[Phase 01's checklist](../planning/typedb-server-adapter/phases/01-the-adapter/checklist.md). Two corrections from
the same runs:

- **D2.** `@typedb/driver-http` 3.10.0 parses answers with `Response.json()`, so an integer past 2^53 arrives as a
  different number; it does not answer `bigint`. The adapter refuses an integer it cannot hold exactly. Whether to
  replace the driver with our own client (D2's one file) is left to Phase 02, which did (below).
- **D10.** The adapter passes `Number.MAX_SAFE_INTEGER`, not `null`, and also treats HTTP 206 or a `warning` that
  says answers were cut as the truncation.

## Amendment, Phase 02: our own client

**Decided 2026-12-13 by the founder**, on three options: keep driver 3.10.0, raise it to 3.15.0, or write our own
client behind `TypeDbClient`. The adapter now speaks TypeDB's HTTP API with its own client, `httpClient` in
`libs/typedb-server/src/typedb-client.ts`, over the global `fetch`, and `@typedb/driver-http` is no longer a
dependency.

Why, from what Phase 01 and Phase 02 measured:

- **Exact integers.** Driver 3.10.0 reads an integer past 2^53 as a different number. Our client parses with
  `JSON.parse` and the number's source text (Node 22), so such an integer arrives as a `bigint` from its digits; the
  live `test-server` checks one stored and one computed. Drivers 3.14.0 and later are exact too.
- **A request timeout.** No driver version up to 3.15.0 takes a timeout or an `AbortSignal`, so a server that stops
  answering hangs the call. Every request of ours is bounded by `requestTimeoutMs` (default five minutes) and fails
  as `typedb.timeout`.
- **Errors we control.** The driver throws the raw `Response` for an error body that is not TypeDB's JSON, and 3.15.0
  changed its error answers again (an unreachable server became a 503 `HDR1`). Ours answers every case as a
  `TypeDbFailure` and never throws.
- **No version to keep in step.** D9 no longer pins a driver beside the server.

What it costs: about 200 lines we keep up with TypeDB's HTTP API (sign-in with a bearer token and one retry on 401,
databases, one-shot queries, transactions), and no help with TLS roots or translated cluster addresses, which the
driver had and the adapter never used. A server behind a private certificate authority is reached with Node's own
`NODE_EXTRA_CA_CERTS`.

## Amendment, Phase 03: one write at a time, and the stores on a server

**Decided 2026-12-13 by the founder**, on how the stores answer a `@key` duplicated by two concurrent writers (the
Consequences above): serialize writes within a process. `TypeDBServerEngine` now runs one write at a time per
engine: a `define`, an `execute` outside a transaction and a `transaction` each wait for the write before them to
end, so the second writer sees the first's key and TypeDB refuses it (`CNT9`). The work's own calls inside its
transaction never wait, or it would wait on itself; reads never wait. This is what TypeDBLite already does, so a
store behaves the same on both engines within one process.

What it does not cover: **two processes on one database** (two `data-store` sidecars, or an application and a
script) still race, because each has its own engine. The guide says **one writer per database**. The contract
suite's concurrent case opens two engines, so it still records `'both-commit'` on a server. Making the key unique
across processes would need something beyond the engine, such as a lock every writer takes; that would be its own
decision.

The rest of Phase 03, for the record:

- **D7 is implemented.** The document store's runtime module takes an `engine`; with one that has no change log,
  `search` and `compact` (whose `reclaim` is the vacuum) throw `OperationUnavailableError`, code
  `operation-unavailable`, exit code 3, saying "Full-text search needs a TypeDBLite store" or "Compacting revision
  history needs a TypeDBLite store". A search that is only structural (kind, facets, tags) refuses too: answering
  half of a search would look like a full search that found less.
- **Repeated attributes are owned with `@card(0..)`**: `node-facet`, `doc-facet`, `doc-tag`. TypeDB's `owns`
  allows one value by default, so a second tag was refused at commit. TypeDBLite accepts the annotation with an
  information diagnostic, so stores written before reopen unchanged.
- **The data store chooses its engine** with `DATA_STORE_ENGINE` (or `--engine` after a long-lived mode):
  `typedblite`, the default, or `typedb`, which needs `TYPEDB_URL`, `TYPEDB_DATABASE`, `TYPEDB_USERNAME` and
  `TYPEDB_PASSWORD`. Both stores share that one database, which the data store creates when missing (a store's own
  database, unlike D4's default for a caller of `connect`). Until Phase 04 publishes `@typedblite/typedb-server`, the
  data store loads it only when asked, from the repository, and it is a development dependency there.
- **D6's nightly run starts**: `.github/workflows/typedb-server.yml` runs on a schedule as well as by hand, and its
  new `stores` job runs the acceptance features with both stores on the server (`acceptance:test-server`).

## References

- [ADR-002](adr-002-typeql-engine-as-a-port.md): the port and the guarantees
- [ADR-004](adr-004-typedblite-execution-diagnostics-as-a-returned-report.md): the execution report D5 imitates
- [ADR-005](adr-005-typedb-s-behaviour-specification-is-typedblite-s-conformance-oracle.md) and
  [ADR-007](adr-007-a-scenario-typedb-itself-fails-is-a-deviation.md): the oracle and its server
- [ADR-011](adr-011-the-workbench-runs-typeqlite-in-a-separate-engine-host-process.md): the engine host, untouched
  unless D8 is answered otherwise
- [TypeDB HTTP API reference](https://typedb.com/docs/reference/typedb-http-api/)
- [TypeDB TypeScript HTTP driver](https://typedb.com/docs/reference/typedb-http-drivers/typescript/) (used until
  the Phase 02 amendment)
- [TypeDB drivers](https://typedb.com/docs/home/install/drivers)
- [TypeDB `define` reference](https://typedb.com/docs/typeql-reference/schema/define/)
