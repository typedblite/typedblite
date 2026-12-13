---
kind: summary
status: complete
feature: typedb-server-adapter
phase: 02-transactions-and-contract
---

# Phase 02 — Transactions and the engine contract suite: Summary

**Closed:** 2026-12-13 · **Branch:** `claude/project-thread-boiym8`, into `main` by pull request (the session could
push only to that branch) · **Checklist:** [checklist.md](checklist.md)

## Goal

Run a handle's `transaction(work)` on one TypeDB write transaction, and prove the ADR-002 guarantees on both engines
with one suite.

## What was built

- **Transactions** in `TypeDBServerEngine`: one TypeDB write transaction per `transaction(work)`, keyed by async
  context so only the work's own calls join it. A throw closes it unsaved and rethrows; a refused statement ends it
  (`typedb.transaction-failed`, with the refusal as its cause); a refused commit is its error; a timed-out one is
  `typedb.transaction-expired`; nesting and `define` inside are refused; `close` closes what is still open.
- **The engine contract suite**, `describeEnginePort` in `libs/node-host/test/engine-port.contract.ts`: the guarantee
  and transaction specs lifted out of `node-host`, run on `SqliteEngine` in every `test`, and on a server by the new
  `test-server` target, which the `engine-contract` job of `.github/workflows/typedb-server.yml` runs against
  TypeDB 3.10.4.
- **Our own HTTP client** (founder's choice, ADR-019 D2 and D9 amended): exact integers past 2^53 as `bigint`, a
  timeout on every request (`requestTimeoutMs`, `typedb.timeout`), failures that never throw, and
  `@typedb/driver-http` removed.

## Findings

1. **Three differences between the engines**, which the contract records instead of skipping: TypeDB refuses a
   missing `@key` at commit and TypeDBLite accepts it; after a refusal inside a transaction TypeDB's transaction has
   ended and TypeDBLite's carries on; two concurrent writers of the same `@key` both commit on TypeDB, where
   TypeDBLite serializes them.
2. **TypeDB 3 removes an attribute that nothing owns** (unless its type is `@independent`), so a check that inserts
   bare attributes reads none back.
3. **Driver 3.15.0 was no way out**: exact integers, but no request timeout and changed error answers (an
   unreachable server became a 503 `HDR1`).

## Not done

- How the stores answer a `@key` duplicated by two concurrent writers, and the document store's `@card(0..)`: Phase 03.
- Publishing the package, the guide sections and the known limitations: Phase 04.

## Exit evidence

- `engine-contract` job on TypeDB 3.10.4: run 49066655886 (24 of 24, on the driver), and run 49067583369 on our own
  client (25 of 25: the contract and the exact-integer check).
- Local: `typecheck`, `lint` and `test` green on `node-host` (80 passed, 1 skipped) and `typedb-server` (99 specs,
  98.9% of statements, 95.1% of branches).

## Handoff to Phase 03

The graph store, the data store and the document store can now be given `TypeDBServerEngine`. Phase 03 adds
`@card(0..)` to the document store schema and decides how the stores answer the concurrent duplicate key.
