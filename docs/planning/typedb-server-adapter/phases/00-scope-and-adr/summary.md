---
kind: summary
status: complete
feature: typedb-server-adapter
phase: 00-scope-and-adr
---

# Phase 00 — Scope and the ADR: Summary

**Closed:** 2026-12-12 · **Branch:** `claude/project-thread-4og4py` (no feature or phase branch cut yet) ·
**Checklist:** [checklist.md](checklist.md)

## Goal

Answer the feature document's nine open questions, record the answers in an ADR, record what TypeDB 3.x actually
does where the adapter depends on it, and leave Phase 01 nothing to decide.

## What was built

No code, as planned.

- [ADR-019](../../../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md), accepted:
  eleven decisions, D1 to D11.
- The [feature document](../../typedb-server-adapter.feature.md), updated to match: status, Phase Plan, Phase Intent,
  open questions answered, Deferred.
- [Phase 01's checklist](../01-the-adapter/checklist.md), opened early to carry the live-server checks.

## What the findings changed

Read from TypeDB's documentation, its behaviour spec and this repository; none was run against a server.

1. **TypeDB answers at most 10,000 rows by default**, and the graph store reads whole graphs in one query. Without
   D10 a large graph would come back silently cut short.
2. **Key constraints fail at commit, not at insert.** D11 maps errors at commit, and the unique-constraint detector
   learns TypeDB's message.
3. **Only `node-host` consumers go through the port.** `@typedblite/session` (the CLI, engine host, notebook,
   debugger and explorer) holds the interpreter directly, which is why D8 keeps them local.
4. **A TypeDB iid is hex and cannot be numbered**, so the adapter has cells of its own (D3). Neither store
   repository reads `iid`.
5. **TypeScript reaches TypeDB 3.x over HTTP only.** D2 pins `@typedb/driver-http` behind an internal client.

## Founder decisions — 2026-12-12

| Question | Decision | Recorded |
| -------- | -------- | -------- |
| Do the CLI and the Workbench open a server? | No, they stay local; Phase 05 moved to Deferred | ADR-019 D8 |
| The other ten recommendations | Accepted as written | ADR-019 D1–D7, D9–D11 |
| Where the live-server checks run | Phase 01, in a manual CI job with TypeDB 3.10.4 | ADR-019, Checks left for a live server |

## What was not done

- **The seven live-server checks.** No TypeDB server could be reached where this phase ran: no Docker daemon, and
  TypeDB's download host is not allowed there. None of them changes a decision; each changes a detail of Phase 01.
  They open [Phase 01's checklist](../01-the-adapter/checklist.md) and are listed under Deferred in the feature
  document.
- **The feature and phase branches.** The work is on `claude/project-thread-4og4py` until the founder says to push
  `feat/typedb-server-adapter`.

## Exit evidence

- Every checklist item is ticked, or struck through with its reason.
- The relative links in the three planning documents and ADR-019 resolve.

## Handoff to Phase 01

Start with the CI job and the seven checks; their results set D10's limit handling and D11's error detector. Then
scaffold `libs/typedb-server` with the Nx generator, as the feature document's Phase Intent for 01 says.
