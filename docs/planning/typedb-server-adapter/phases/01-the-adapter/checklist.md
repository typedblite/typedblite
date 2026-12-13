---
kind: checklist
status: not-started
feature: typedb-server-adapter
phase: 01-the-adapter
---

# Phase 01 — The adapter

**Branch (when started):** `phase/typedb-server-adapter/01-the-adapter`, from `feat/typedb-server-adapter` ·
**Feature:** [TypeDB server adapter](../../typedb-server-adapter.feature.md) · **Governed by:**
[ADR-019](../../../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md)

**Goal.** Measure what TypeDB 3.10.4 actually does where the adapter depends on it, then build
`@typedblite/typedb-server` to match.

This checklist was opened early, on 2026-12-12, to carry the seven live-server checks that Phase 00 could not run (no
TypeDB server was reachable there). The rest of the checklist is written when the phase starts.

## A live server first

- [ ] A `workflow_dispatch` CI job with `typedb/typedb:3.10.4` as a service container (ADR-019 D6, brought forward
      from Phase 02), and a probe script it runs that prints each result below

## The live-server checks (moved from Phase 00)

Each row is in ADR-019,
[Checks left for a live server](../../../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md#checks-left-for-a-live-server),
with the decision it changes. Record the result here and in the ADR.

- [ ] Error code and message: duplicate `@key`, missing key, two keys on one instance (D11's detector)
- [ ] Lifting `answerCountLimit`, and what a truncated answer carries (D10)
- [ ] `commit: true` on `/v1/query`, for a read and for a write that fails at commit (the one-shot path)
- [ ] Commit conflict between two write transactions: status and code (error mapping)
- [ ] A transaction past its timeout: status and code (error mapping)
- [ ] The graph and document store schemas and repository queries, accepted unchanged (Phase 03 scope)
- [ ] Re-defining the store schemas on reopen (`openSchemaDatabase` on a server)

## The adapter

Written when the phase starts, from the feature document's Phase Intent for 01.
