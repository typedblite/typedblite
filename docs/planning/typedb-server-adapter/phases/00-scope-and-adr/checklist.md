---
kind: checklist
status: complete
feature: typedb-server-adapter
phase: 00-scope-and-adr
---

# Phase 00 — Scope and the ADR

**Branch:** `claude/project-thread-4og4py` for now (see Process) · **Opened:** 2026-12-12 ·
**Feature:** [TypeDB server adapter](../../typedb-server-adapter.feature.md)

**Goal.** Answer the feature's nine open questions, record them in an ADR, record what TypeDB 3.x actually does for
the behavior the adapter depends on, and leave Phase 01 nothing to decide. This phase writes no code.

## Process

- [~] ~~Cut `feat/typedb-server-adapter` from `main`, and `phase/typedb-server-adapter/00-scope-and-adr` from it~~:
      the work is on `claude/project-thread-4og4py` until the founder says to push the feature and phase branches.
- [~] ~~Build, typecheck and test green; conformance not regressed~~: this phase changed documents only.
- [~] ~~Merge the phase branch into the feature branch~~: no phase branch was cut (see above).

## Findings (read, not run)

- [x] Who goes through the port: only `node-host` consumers. `@typedblite/session` (CLI, engine host, notebook,
      debugger, explorer) holds the interpreter directly; the document store constructs `SqliteEngine` for its
      change log
- [x] Drivers: TypeScript reaches TypeDB 3.x over HTTP only (`@typedb/driver-http`, Apache-2.0, no dependencies,
      `3.10.0` to `3.15.0` published; `latest` is `3.16.0-rc0`)
- [x] 🔴 `answerCountLimit` defaults to 10,000, and the graph store reads whole graphs in one query (ADR-019 D10)
- [x] 🔴 A missing key, and two keys on one instance, fail at commit in TypeDB's spec (ADR-019 D11)
- [x] Deleting a role player removes it, and an empty relation is cleaned up (spec, `delete.feature`)
- [x] `define` is idempotent (TypeDB's reference)
- [x] Write transactions: snapshot isolation, may fail on commit; schema transactions exclusive; timeout default
      5 minutes (HTTP API reference)
- [x] Neither store repository reads `iid`

## Measurements (need a live TypeDB 3.10.4)

No TypeDB server was reachable where this phase ran: no Docker daemon, and TypeDB's download host is not allowed
there. The founder moved all seven to Phase 01 on 2026-12-12; they open
[Phase 01's checklist](../01-the-adapter/checklist.md). Each row is in ADR-019,
[Checks left for a live server](../../../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md#checks-left-for-a-live-server).

- [~] ~~Error code and message: duplicate `@key`, missing key, two keys on one instance~~: moved to Phase 01
- [~] ~~Lifting `answerCountLimit`, and what a truncated answer carries~~: moved to Phase 01
- [~] ~~`commit: true` on `/v1/query`, for a read and for a write that fails at commit~~: moved to Phase 01
- [~] ~~Commit conflict between two write transactions~~: moved to Phase 01
- [~] ~~A transaction past its timeout~~: moved to Phase 01
- [~] ~~The graph and document store schemas and repository queries, unchanged~~: moved to Phase 01
- [~] ~~Re-defining the store schemas on reopen~~: moved to Phase 01

## Decisions

- [x] D8 the CLI and the Workbench stay local (founder, 2026-12-12); Phase 05 moved to Deferred
- [x] D1 name, D2 driver, D3 cells, D4 database creation, D5 diagnostics, D6 CI, D7 document store, D9 version,
      D10 answer limit, D11 commit-time errors: accepted as written (founder, 2026-12-12)

## Outputs

- [x] [ADR-019](../../../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md) written,
      and accepted (2026-12-12)
- [x] The feature document updated: status, Phase Plan, open questions point at ADR-019
- [x] ADR-019 accepted, and the feature document's open questions marked answered
- [x] [`summary.md`](summary.md)
- [x] The Phase Plan row reads `Complete` with a link to the summary
