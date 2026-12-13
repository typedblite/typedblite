---
kind: checklist
status: complete
feature: typedb-server-adapter
phase: 03-stores-on-a-server
---

# Phase 03 — The stores on a server

**Branch:** `claude/project-thread-cdcjv1`, from `main` (the session that built this phase could push only to that
branch) · **Feature:** [TypeDB server adapter](../../typedb-server-adapter.feature.md) · **Governed by:**
[ADR-019](../../../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md)

**Goal.** Run the graph store, the document store and the data store on a TypeDB server, and prove it with the
stores' acceptance features against TypeDB 3.10.4.

## The duplicate key (from Phase 01)

- [x] How the stores answer a `@key` that two concurrent writers both commit on a server. **Decided 2026-12-13 by
      the founder: serialize writes within a process**, as TypeDBLite does; two processes on one database can still
      race, and the guide says one writer per database
- [x] `TypeDBServerEngine` runs one write at a time: a `define`, an `execute` outside a transaction and a
      `transaction` each wait for the write before them; the work's own calls inside its transaction never wait;
      reads never wait; a write still waiting when the engine closes is refused as closed
- [x] Unit specs on the stubbed client (order, reads alongside, a failed write or a thrown work frees the next);
      `typedb-server` unit suite 105 specs
- [x] Live: one engine, two concurrent writers of one `@key`, by transaction and by one-shot insert: the second is
      refused (`server-test/one-writer.test.ts`, run 49071810533, 2 of 2). The contract suite's two-engine case
      stays `'both-commit'`
- [x] ADR-019 amended (Phase 03), and its Consequences bullet answered

## Repeated attributes (from Phase 01)

- [x] `owns node-facet @card(0..)`, `owns doc-facet @card(0..)`, `owns doc-tag @card(0..)`: TypeDB's `owns`
      allows one value by default
- [x] A store written under the schema without them reopens under the schema with them and keeps every value,
      graph and document store alike (TypeDBLite reports the annotation only as information)
- [x] The old-schema helpers that strip `owns <name>` take the annotation too (`old-schema-peer`, the doc-ingest
      Phase 03 measurement's `schemas.mjs`, the data store's end-to-end test)

## The stores take the server's engine

- [x] Graph store: its runtime module already took `engine` (nothing to change)
- [x] Document store: the runtime module takes an `engine` the caller keeps and closes. With no change log, `search`
      and `compact` (whose `reclaim` is the vacuum) throw `OperationUnavailableError`, code
      `operation-unavailable`, exit code 3, named by operation (ADR-019 D7); a structural-only search refuses too.
      Add, get, list, update and remove work as usual
- [x] Data store: `DATA_STORE_ENGINE` (`typedblite`, the default, or `typedb`) and `--engine` after `--sidecar`,
      `--mcp` or `--repl`; `typedb` needs `TYPEDB_URL`, `TYPEDB_DATABASE`, `TYPEDB_USERNAME`, `TYPEDB_PASSWORD`,
      names each one missing, never prints the password. Both stores share one engine on one database, created when
      missing, closed on shutdown
- [x] `@typedblite/typedb-server` stays private until Phase 04, so the data store loads it only when asked and lists
      it as a development dependency (a published data store never imports it at load)
- [x] Specs: document store on an engine without a change log, directly and through the runtime module; the data
      store's environment and engine flag, unit and through the built binary

## Acceptance against a server

- [x] `acceptance:test-server`: the same features through the real composition root, both stores on the server,
      one database per scenario, deleted after it; fails rather than falls back without `TYPEDB_URL`
- [x] `@change-log` on the 9 scenarios that need full-text search or compaction (local only); 3 `@typedb-server`
      scenarios check the refusals and that remove works (server only)
- [x] `.github/workflows/typedb-server.yml`: a `stores` job, and a nightly schedule (ADR-019 D6)
- [x] Run 49071663840 on TypeDB 3.10.4: stores 87 of 87 scenarios, engine contract 25 of 25, live checks green;
      run 49071810533 with the one-writer check: 87 of 87, and 27 of 27 in `test-server`

## Before review

- [x] Local gate for the touched projects (`typecheck`, `test` on `typedb-server`, `document-store-*`,
      `graph-store-infrastructure`, `data-store`, `acceptance`): green; acceptance 93 of 93 locally
- [x] The data store README (configuration, on a TypeDB server), the known-limitations note (one writer per
      database), the feature document's Phase 03 row, status line and Deferred
- [x] `summary.md` for this phase, status `complete`
- [x] A pull request into `main` for the founder's review; merging waits for his word
