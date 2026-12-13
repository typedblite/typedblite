---
kind: checklist
status: complete
feature: typedb-server-adapter
phase: 02-transactions-and-contract
---

# Phase 02 — Transactions and the engine contract suite

**Branch:** `claude/project-thread-boiym8`, from `main` (the session that built this phase could push only to that
branch) · **Feature:** [TypeDB server adapter](../../typedb-server-adapter.feature.md) · **Governed by:**
[ADR-019](../../../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md)

**Goal.** Run a handle's `transaction(work)` on one TypeDB write transaction, and prove the ADR-002 guarantees on
both engines with one suite.

## Close Phase 01

- [x] Phase 01's checklist marked complete, its `summary.md` written, and the feature document's status line and
      phase table updated

## Transactions

- [x] `TypeDbClient` gains `openTransaction`, `query`, `commit` and `close` over `/v1/transactions`; like the
      one-shot calls, none of them throws
- [x] `TypeDBServerEngine.transaction(work)` opens one TypeDB write transaction, runs `work` inside it, and commits.
      Statements inside go to that transaction; a caller outside it, or one that comes after it ended, runs
      one-shot as before
- [x] `work` throws: the transaction is closed and the same error is rethrown (nothing is committed)
- [x] A statement refused inside the transaction: TypeDB has already closed it (Phase 01), so every later statement
      inside is refused with `typedb.transaction-failed`, carrying the first refusal as its cause, and the
      transaction is never committed, even when `work` catches the refusal and returns
- [x] A refused commit (a missing key, `CNT5`; a conflict, `STC2`) is the transaction's error (D11)
- [x] A transaction past `transactionTimeoutMs` (a new `connect` option, passed to TypeDB as
      `transactionTimeoutMillis`) answers `TSV12`; the adapter reports it as `typedb.transaction-expired`
- [x] A nested `transaction` and a `define` inside one are refused (`typedb.nested-transaction`,
      `typedb.define-in-transaction`); `close` closes any transaction still open
- [x] Unit specs on the stubbed client: 89 specs, 98.7% of statements, 94.2% of branches

## The engine contract suite

- [x] `libs/node-host/test/engine-port.contract.ts`: `describeEnginePort(label, subject)`, the guarantee and
      transaction specs lifted out of `typedblite-database.engine.test.ts` and `…transaction.test.ts` and written
      against the `TypeDBLiteDatabase` handle, so the same specs run on any engine
- [x] Where the engines answer differently, the subject says so in `differences`, and the suite asserts that
      engine's own answer rather than skipping it:
  - **A missing `@key`.** TypeDB refuses it (at commit, `CNT5`); TypeDBLite accepts it.
  - **After a refusal inside a transaction.** TypeDBLite's transaction carries on; TypeDB's has ended.
  - **The same `@key` inserted by two concurrent transactions.** TypeDBLite serializes them, so the second is
    refused; TypeDB lets both commit (Phase 01's finding, ADR-019 Consequences). The suite records it on the
    server and skips it on TypeDBLite, where the handle never runs two writers at once.
- [x] Run on `SqliteEngine` in `node-host`'s `test` always: 23 passed, 1 skipped (the concurrent case)
- [x] Run on `TypeDBServerEngine` under `TYPEDB_URL` by a new `test-server` target
      (`libs/typedb-server/server-test/`, its own Vitest config, not part of `test`)
- [x] `.github/workflows/typedb-server.yml` gains an `engine-contract` job (TypeDB 3.10.4 as a service) that runs
      `test-server`: run 49066655886, 24 of 24 passed; on our own client, run 49067583369, 25 of 25

## The driver question (from Phase 01)

- [x] Keep `@typedb/driver-http` 3.10.0, raise it, or replace it with our own client behind `TypeDbClient`
      (ADR-019 D2). **Decided 2026-12-13 by the founder: our own client.** Facts found for the decision:
  - 3.10.0 parses answers with `Response.json()`, so an integer past 2^53 loses precision; the adapter refuses
    such an integer. It has no request timeout or `AbortSignal`, and throws the raw `Response` on an error body
    that is not TypeDB's JSON.
  - Driver 3.14.0 and later (3.15.0 today) parse integers past 2^53 exactly, as `bigint`. 3.15.0 still has no
    request timeout, and its error answers changed: an unreachable server is a 503 with code `HDR1` and the
    message "Cannot connect to any server …", and an answer that is not JSON is no longer reported as such. Three
    of the client's specs fail on it unchanged. Raising the driver alone also breaks D9's rule that the driver
    and the server version move together.
  - Node 22's `JSON.parse` gives a reviver the source text of each number, so our own client could read integers
    exactly, and `fetch` takes an `AbortSignal` for a request timeout.

- [x] `httpClient` in `src/typedb-client.ts`, over `fetch`: signs in with a bearer token (one sign-in shared by calls
      made together, signed in again once on a 401), reads every answer with `parseExactJson` so an integer past
      2^53 arrives as a `bigint`, bounds every request by `requestTimeoutMs` (a new `connect` option, default five
      minutes, failing as `typedb.timeout`), and answers every failure without throwing
- [x] `@typedb/driver-http` removed from the package and the lockfile; `test-server` cleans up with `fetch`
- [x] ADR-019 amended: D2 (our own client) and D9 (no driver pin to raise with the server)
- [x] A live check of exact integers, stored and computed, in `test-server`; 99 unit specs, 98.9% of statements,
      95.1% of branches

## Before review

- [x] Local gate for the touched projects (`typecheck`, `lint`, `test` on `node-host` and `typedb-server`): green
- [x] The feature document: Phase 02 row, status line, the driver outcome in Deferred
- [x] `summary.md` for this phase, status `complete`
- [x] A pull request into `main`; the founder asked for it to be merged once the live suite was green
