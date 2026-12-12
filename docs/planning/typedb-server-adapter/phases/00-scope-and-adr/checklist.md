---
kind: checklist
status: in-progress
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

No TypeDB server was reachable where this phase ran (no Docker daemon). Each row is in ADR-019,
[Checks left for a live server](../../../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md#checks-left-for-a-live-server).

- [ ] Error code and message: duplicate `@key`, missing key, two keys on one instance
- [ ] Lifting `answerCountLimit`, and what a truncated answer carries
- [ ] `commit: true` on `/v1/query`, for a read and for a write that fails at commit
- [ ] Commit conflict between two write transactions
- [ ] A transaction past its timeout
- [ ] The graph and document store schemas and repository queries, unchanged
- [ ] Re-defining the store schemas on reopen

## Decisions

- [x] D8 the CLI and the Workbench stay local (founder, 2026-12-12); Phase 05 moved to Deferred
- [x] D1 name, D2 driver, D3 cells, D4 database creation, D5 diagnostics, D6 CI, D7 document store, D9 version,
      D10 answer limit, D11 commit-time errors: accepted as written (founder, 2026-12-12)

## Outputs

- [x] [ADR-019](../../../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md) written,
      and accepted (2026-12-12)
- [x] The feature document updated: status, Phase Plan, open questions point at ADR-019
- [x] ADR-019 accepted, and the feature document's open questions marked answered
- [ ] `summary.md`
- [ ] The Phase Plan row reads `Complete` with a link to the summary
