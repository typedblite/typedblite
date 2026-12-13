---
kind: summary
status: complete
feature: typedb-server-adapter
phase: 01-the-adapter
---

# Phase 01 — The adapter: Summary

**Closed:** 2026-12-13 · **Branch:** `claude/project-thread-yania7`, merged into `main` as
[PR 212](https://github.com/typedblite/typedblite/pull/212) (no feature or phase branch cut; the session could push only
to that branch) · **Checklist:** [checklist.md](checklist.md)

## Goal

Measure what TypeDB 3.10.4 actually does where the adapter depends on it, then build `@typedblite/typedb-server` to
match, outside transactions.

## What was built

- `.github/workflows/typedb-server.yml`: a `workflow_dispatch` job with `typedb/typedb:3.10.4` as a service container
  (ADR-019 D6, brought forward from Phase 02), running `tools/typedb-server-checks.mjs`, which records what the server
  answers and asserts nothing.
- The seven live-server checks moved from Phase 00, run four times on 2026-12-13 and recorded in the checklist and in
  ADR-019's table.
- `libs/typedb-server` (`@typedblite/typedb-server`, private): `TypeDBServerEngine.connect`, `define`, `execute` and
  `query` as one-shot queries with the answer limit lifted, `persist` a no-op, `close` that never deletes, the
  adapter's own cell with TypeDB's hex iid and TypeDBLite's value text, and errors with a diagnostic attached. The
  driver is reached only through `TypeDbClient`. 70 specs on stubs; no server needed for `test`.
- `isUniqueConstraintViolation` pinned to TypeDB 3.10.4's own duplicate-key message, in `node-host`.

## What the findings changed

1. **`answerCountLimit: null` does not lift TypeDB's 10,000-row default**; a number does. D10's detail corrected.
2. **Driver 3.10.0 loses integers past 2^53** (it parses with `Response.json()`), so D2's `bigint` claim was wrong.
   The adapter refuses such an integer rather than return a different number.
3. 🔴 **A failed query closes TypeDB's transaction**, and a timed-out transaction answers like an unknown one
   (`TSV12`). Both shape Phase 02's transaction mapping.
4. 🔴 **Two write transactions inserting the same `@key` value both commit.** Recorded in ADR-019 as a consequence.
5. **The document store needs `@card(0..)` on its repeated attributes** on a server; the graph store works unchanged.

## What was not done

- **Transactions, the engine contract suite and the `test-server` target**: Phase 02, as planned.
- **Whether to keep the driver**: Phase 02 (feature document, Deferred).
- **The concurrent duplicate key, and the document store's `@card(0..)`**: Phase 03 (feature document, Deferred).

## Exit evidence

- Four green runs of the workflow (49062486461, 49062722805, 49062839086, 49063009309).
- PR 212's CI: every required check green; an unrelated macOS graph store replication test failed once and passed on
  its re-run.
- The adapter's 70 specs pass with 98.7% of statements covered.

## Handoff to Phase 02

Add `transaction(work)` on one TypeDB write transaction, mapping the two `TSV12` cases from finding 3. Lift the
node-host guarantee and transaction specs into an engine contract suite, run it on `SqliteEngine` always and on the
adapter in a `test-server` target that the workflow runs. Bring the driver question to the founder.
