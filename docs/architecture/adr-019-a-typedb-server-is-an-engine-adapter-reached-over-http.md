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
  to Phase 01 (founder, 2026-12-12); none of them changes a decision.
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
- 🔴 **Deleting a role player behaves differently** (finding 5). A store that relies on the local refusal loses it
  on a server.
- **No replication, change stream or full-text search on a server.** A server is itself the shared store.
- **Every call is a network round trip.** `oracle-bench` measures it; the guide quotes it rather than promising it.
- **A third-party dependency** on TypeDB's release cadence, contained by D2's wrapper and exact pin.

## Checks left for a live server

No TypeDB server could be reached where Phase 00 ran, so the founder moved these to Phase 01 on 2026-12-12. Phase 01
brings forward D6's manual CI job (TypeDB `3.10.4` as a service container) and runs them there before the adapter is
written; each result goes into Phase 01's checklist.

| Check | Changes |
| ----- | ------- |
| TypeDB's exact error code and message for a duplicate `@key`, a missing key, two keys on one instance | D11's detector |
| How to lift `answerCountLimit` (a large number, or `null`) and what a truncated answer carries | D10 |
| What `commit: true` on `/v1/query` does for a read and for a write that fails at commit | The one-shot path |
| A commit conflict between two write transactions: its status and code | The error mapping |
| A transaction past `transactionTimeoutMillis`: its status and code | The error mapping |
| The graph and document store schemas, and every query their repositories send, accepted unchanged | Phase 03 scope |
| Re-defining the store schemas on reopen is accepted (expected from finding 6) | `openSchemaDatabase` on a server |

## References

- [ADR-002](adr-002-typeql-engine-as-a-port.md): the port and the guarantees
- [ADR-004](adr-004-typedblite-execution-diagnostics-as-a-returned-report.md): the execution report D5 imitates
- [ADR-005](adr-005-typedb-s-behaviour-specification-is-typedblite-s-conformance-oracle.md) and
  [ADR-007](adr-007-a-scenario-typedb-itself-fails-is-a-deviation.md): the oracle and its server
- [ADR-011](adr-011-the-workbench-runs-typeqlite-in-a-separate-engine-host-process.md): the engine host, untouched
  unless D8 is answered otherwise
- [TypeDB HTTP API reference](https://typedb.com/docs/reference/typedb-http-api/)
- [TypeDB TypeScript HTTP driver](https://typedb.com/docs/reference/typedb-http-drivers/typescript/)
- [TypeDB drivers](https://typedb.com/docs/home/install/drivers)
- [TypeDB `define` reference](https://typedb.com/docs/typeql-reference/schema/define/)
