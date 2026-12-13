---
kind: summary
status: complete
feature: typedb-server-adapter
phase: 03-stores-on-a-server
---

# Phase 03 — The stores on a server: Summary

**Closed:** 2026-12-13 · **Branch:** `claude/project-thread-cdcjv1`, into `main` by pull request (the session could
push only to that branch) · **Checklist:** [checklist.md](checklist.md)

## Goal

Run the graph store, the document store and the data store on a TypeDB server, and prove it with the stores'
acceptance features against TypeDB 3.10.4.

## What was built

- **One write at a time per engine** (founder's choice, ADR-019 amended): `TypeDBServerEngine` queues its defines,
  one-shot writes and transactions, so within a process a duplicate `@key` is refused as it is on TypeDBLite.
- **Repeated attributes owned with `@card(0..)`** in both store schemas; local stores reopen unchanged.
- **The document store on an engine without a change log**: search and compaction refused by name (ADR-019 D7),
  everything else as usual.
- **The data store on a server**: `DATA_STORE_ENGINE=typedb` or `--engine typedb`, with the server named by four
  `TYPEDB_*` variables; both stores share one database.
- **Acceptance on a server**: `acceptance:test-server` and a nightly `stores` job in the TypeDB server workflow.

## Findings

1. **All 87 store scenarios that do not need the change log pass on TypeDB 3.10.4** once the repeated attributes
   carry `@card(0..)`; no other schema or query change was needed.
2. **Two engines still race on one database.** Serializing covers one process; the guide says one writer per
   database, and the contract suite keeps recording `'both-commit'` for two engines.
3. **A published package cannot import a private one at load.** The data store loads the adapter only when asked
   until Phase 04 publishes it.

## Not done

- Publishing `@typedblite/typedb-server`, then making it a dependency of the data store; the guide sections and the
  full known-limitations list: Phase 04.
- Uniqueness across processes on one server: not planned; it would need a decision of its own.
- Issue 213 (a change log kept by a proxy in front of TypeDB) is a separate feature.

## Exit evidence

- TypeDB server workflow, run 49071663840 on TypeDB 3.10.4: `stores` 87 of 87 scenarios (411 steps), `engine
  contract` 25 of 25, `live checks` green; run 49071810533 adds the live one-writer check: 87 of 87 scenarios and 27
  of 27 in `test-server`.
- Local: `typecheck` and `test` green on `typedblite-typedb-server` (105 specs), `document-store-*`,
  `graph-store-infrastructure` (37), `data-store` (145) and `acceptance` (93 scenarios).

## Handoff to Phase 04

Add `@typedblite/typedb-server` to `tools/publishable.mjs` and `nx.json`, move it from the data store's development
dependencies to its dependencies, and write the guide section on running the stores on a server, starting from the
data store README's "On a TypeDB server" and ADR-019's Phase 03 amendment.
