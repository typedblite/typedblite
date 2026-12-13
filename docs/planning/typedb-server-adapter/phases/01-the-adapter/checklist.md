---
kind: checklist
status: in-progress
feature: typedb-server-adapter
phase: 01-the-adapter
---

# Phase 01 — The adapter

**Branch:** `claude/project-thread-yania7`, from `main` (the session that built this phase could push only to that
branch; the plan's `phase/typedb-server-adapter/01-the-adapter` was not used) ·
**Feature:** [TypeDB server adapter](../../typedb-server-adapter.feature.md) · **Governed by:**
[ADR-019](../../../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md)

**Goal.** Measure what TypeDB 3.10.4 actually does where the adapter depends on it, then build
`@typedblite/typedb-server` to match.

This checklist was opened early, on 2026-12-12, to carry the seven live-server checks that Phase 00 could not run (no
TypeDB server was reachable there). The rest was written when the phase started, on 2026-12-13.

## A live server first

- [x] A `workflow_dispatch` CI job with `typedb/typedb:3.10.4` as a service container (ADR-019 D6, brought forward
      from Phase 02), and a probe script it runs that prints each result below:
      `.github/workflows/typedb-server.yml` runs `tools/typedb-server-checks.mjs`, which records rather than asserts,
      prints each check in its own log group, and uploads the whole result as the `typedb-server-checks` artifact.
      Four runs on 2026-12-13 (49062486461, 49062722805, 49062839086, 49063009309), all green, against TypeDB CE
      3.10.4 (`/v1/version`).

## The live-server checks (moved from Phase 00)

Each row is in ADR-019,
[Checks left for a live server](../../../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md#checks-left-for-a-live-server),
with the decision it changes. Record the result here and in the ADR.

- [x] Error code and message: duplicate `@key`, missing key, two keys on one instance (D11's detector)
  - A duplicate `@key` fails **at the query**, one-shot and inside a transaction: HTTP 400, code `CNT9`, message
    `[CNT9] Constraint '@unique' has been violated: there is a conflict for value '"a"'.` followed by a `[DVL9]` key
    line. `isUniqueConstraintViolation(error, 'graph-id')` already answers `true` on it, and both stores' duplicate
    detectors work unchanged.
  - A missing key, and two keys on one instance, fail **at commit**: HTTP 400, `CNT5`,
    `Constraint '@card(1..1)' has been violated: found 0` (or `2`) `instances`, with `DVL8`.
  - 🔴 A failed query inside a transaction **closes the transaction**: the next query or the commit answers 404
    `TSV12` "no open transaction".
- [x] Lifting `answerCountLimit`, and what a truncated answer carries (D10)
  - The default cut is 10,000 rows. A cut answer is **HTTP 206** with
    `warning: "Read query results limit (10000) exceeded. Not all answers are returned."`. A write that answers
    rows is cut at 50 (`Write query results limit (50) exceeded. … all the requested writes are completed.`), and a
    `fetch` is cut too.
  - 🔴 `answerCountLimit: null` does **not** lift it. A number does: `1000000`, `4294967295` and
    `Number.MAX_SAFE_INTEGER` all answered 10,201 rows with HTTP 200 and `warning: null`. `0` answers no rows, cut.
- [x] `commit: true` on `/v1/query`, for a read and for a write that fails at commit (the one-shot path)
  - A read with `commit: true` answers normally. A write with `commit: false` is discarded; with `commit` left out
    it is committed. A write that fails at commit answers 400 `CNT5` (with `HSR18`) and keeps nothing. A one-shot
    schema query answers `answerType: "ok"` with `answers: null`.
  - Other refusals seen: a parse error is 400 `TQL0`, an unknown type 400 `INF2`, an unknown database 404 `TSV1`.
- [x] Commit conflict between two write transactions: status and code (error mapping)
  - Two transactions deleting the same thing: the second commit answers 400 `STC2`, "isolation conflict: Transaction
    uses a lock held by a concurrent commit". A delete racing an added ownership: 400 `CNT5` `@card(0..1)`.
  - 🔴 **Two write transactions that insert the same `@key` value both commit**, leaving two owners of the key. Seen
    three ways: in a database with data, in a fresh one, and with the second query run after the first committed.
    A later insert of that value then fails with `CNT9`. Recorded in ADR-019 as a consequence; see below.
- [x] A transaction past its timeout: status and code (error mapping)
  - With `transactionTimeoutMillis: 1500` and a 3.5 s wait, the query and the commit both answer 404 `TSV12`
    "[TSV12] Operation failed: no open transaction.", the same answer as an unknown transaction id. `close` answers
    200. Nothing written is kept. A read transaction behaves the same.
- [x] The graph and document store schemas and repository queries, accepted unchanged (Phase 03 scope)
  - The graph store: every repository call works unchanged against the server, driven through the real
    `TypeDBLiteGraphRepository` on a probe engine.
  - The document store: everything works (add, get with quotes, backslashes, `$` and braces in the body, list,
    update in a transaction, structural search, remove) **except repeated attributes**. TypeDB's `owns` defaults
    to `@card(0..1)`, so a second `doc-tag`, `doc-facet` or `node-facet` fails at commit with `CNT5`. With
    `@card(0..)` on those three ownerships everything passes, and TypeDBLite accepts `@card(0..)` (an info
    diagnostic, `typedblite.annotation-not-enforced`). → Phase 03 adds `@card(0..)` to both schemas.
- [x] Re-defining the store schemas on reopen (`openSchemaDatabase` on a server)
  - Accepted, for both stores, with data already stored.

### What the cells need (ADR-019 D3), from the same runs

- Concepts arrive as `{kind, type: {kind, label, valueType?}, value?, valueType?, iid?}`. An entity's or relation's
  `iid` is hex (`0x1e00000000000000000000`) and `match $x iid 0x…` round-trips it. An attribute has **no** iid in
  the answer. `includeInstanceTypes: false` gives `type: null`.
- Value text, TypeDB → TypeDBLite (TypeDBLite's own text measured with the runtime for the same inserts):

  | Value type | TypeDB answers | TypeDBLite's text |
  | ---------- | -------------- | ----------------- |
  | double | `2`, `1000`, `-0.25` (JSON numbers) | `2.0`, `1000.0`, `-0.25` |
  | decimal | `"12.3dec"`, `"-7.0dec"`, `"0.0dec"`, `"100.0dec"` | `12.3`, `-7`, `0`, `100` |
  | datetime | `"2026-12-13T10:11:12.345000000"`, `"…10:11:00.000000000"` | `2026-12-13T10:11:12.345`, `…10:11:00` |
  | datetime-tz | `"…12.500000000+01:00"`, `"…12.000000000+00:00"`, `"…12.000000000 Europe/London"` | `…12.5+01:00`, `…12Z`, `…12 Europe/London` |
  | duration | `"PT0S"`, `"P14D"` (from `P2W`), `"PT1.500000000S"` | `PT0S`, `P14D`, `PT1.5S` |
  | integer, boolean, date, string | JSON number, `true`, `"2026-12-13"`, text | the same text |

- 🔴 An integer past 2^53 is exact in the raw JSON text (`9007199254740993`), but `@typedb/driver-http` 3.10.0
  parses answers with `Response.json()`, so it arrives as `9007199254740992`. ADR-019 D2 said the driver answers such
  integers as `bigint`; for 3.10.0 that is wrong. The adapter refuses an integer it cannot hold exactly rather than
  return a different number (ADR-002 Decision 7).
- A `fetch` must wrap an attribute that can be owned more than once in `[]`, or TypeDB refuses it (`QUA12`).
  Documents pass through as TypeDB gives them: a decimal stays `"12.3dec"` and a datetime keeps nanoseconds, which
  is what TypeDBLite's own `fetch` gives too, except that TypeDB writes UTC as `+00:00` where TypeDBLite writes `Z`.
- `/v1/version` answers `{distribution: "TypeDB CE", version: "3.10.4"}`; `/health` answers 204.
- Driver 3.10.0 has no request timeout and no `AbortSignal`, ignores the 206 status (the cut is read from
  `warning`), and throws the raw `Response` when an error body is not TypeDB's JSON.

## The adapter

From the feature document's Phase Intent for 01. Transactions and the contract suite are Phase 02.

- [x] Scaffold `libs/typedb-server` (`@typedblite/typedb-server`, Nx project `typedblite-typedb-server`) by hand,
      mirroring `libs/node-host`. `nx g @nx/js:library` failed here (it installs `@nx/vitest` into a temporary
      directory that has no `vite`) and would also have added the package to the release group, which is Phase 04's.
      🔴 The package is `private: true`, depends on the workspace packages by `"*"` (what `check-packages` asks of
      an unpublished one), and is not in `tools/publishable.mjs` or the release group: Phase 04 changes all three.
- [x] `@typedb/driver-http` pinned to exactly `3.10.0`, reached only through an internal `TypeDbClient`
      (`src/typedb-client.ts`, D2). The client never throws: a refusal, a server it cannot reach, and an answer that
      is not TypeDB's JSON (the driver throws a `SyntaxError` or the raw `Response` for those) are all failures.
- [x] `TypeDBServerEngine.connect({ address, database, username, password, createDatabase })`: signs in by asking
      the version, checks the database, creates it only on `'if-missing'`; `'never'` is the default and refuses a
      missing one with `typedb.database-missing` (D4)
- [x] `define`, `execute` and `query` outside a transaction, one-shot, with `answerCountLimit` set to
      `Number.MAX_SAFE_INTEGER` on every call; a `warning` that says the answer was cut throws
      `typedb.answer-truncated` (D10); any other warning becomes a Warning-severity diagnostic (D5)
- [x] `persist` does nothing; `close` refuses later calls and never deletes the database (the driver has no sign-out
      to call)
- [x] The adapter's cell, `TypeDBServerCell`: `asString`, `asInteger`, `asDouble`, the `is*` tests, `type`, `label`,
      `iidHex`, `iid` (throws), `toString` (`entity:<type>:<iid>` for a thing), with values rendered to TypeDBLite's
      text per the table above (D3). An attribute's `iidHex` throws: TypeDB's answers do not carry it.
- [x] Errors thrown with a diagnostic attached: `TQL…` as `parseFailed`, anything else `typedb.<code>`
      (`typedb.unreachable`, `typedb.unreadable`, or the HTTP status when TypeDB gave no code), source `typedb`, no
      credentials in any message (D5)
- [x] Facts `wrote` and `projected` with `source: 'typedb'` (D5); a `fetch`'s documents passed through
- [x] Unit specs on a stubbed client and a stubbed `fetch`, a golden spec of the value table above, and a
      public-api spec; `test` needs no server. 70 specs, 98.7% of statements.
- [x] `isUniqueConstraintViolation` gets a spec with TypeDB's own message (D11), in `node-host`
- [x] A README for the package, saying it is not published yet

### Left for later phases

- Transactions (`transaction(work)` over `/v1/transactions`), the engine contract suite on both engines, and the
  `test-server` target: Phase 02. A failed query closes TypeDB's transaction, and a timed-out one answers like an
  unknown id (`TSV12`), so Phase 02 maps both.
- Whether to keep the driver (integers past 2^53, no timeout): Phase 02, recorded in the feature's Deferred.
- The temporary `push` trigger used to run the workflow from this branch was dropped before review: a
  `workflow_dispatch` workflow can be dispatched only once it is on the default branch.
