---
kind: checklist
status: in-progress
feature: doc-ingest
phase: 05-packaging
---

# Phase 05 — Packaging

**Branch:** `phase/doc-ingest/05-packaging`, from `feat/doc-ingest` · **Opened:** 2026-12-03 ·
**Feature:** [Documentation Ingest](../../doc-ingest.feature.md) · **Builds on:** [Phase 04](../04-vscode/summary.md)

**Goal.** The data store is bundled in the `.vsix` and found at run time, the e2e runs *Ingest Documentation* in a real VS Code
against the installed package, and the READMEs and `AGENTS.md` say so.

## Process

- [x] Cut `phase/doc-ingest/05-packaging` from `feat/doc-ingest`
      *Evidence:* Cut from feat/doc-ingest at f112f21.
- [x] `data-store:bundle` makes one file that runs, with the schemas beside it
      *Evidence:* dist/main.mjs (ESM, 3.8 MB minified) plus the two schemas; `bundle.test.mts` runs it as a sidecar from another directory and ingests 2 files.
- [x] The extension ships it at `out/data-store/main.mjs` (`sync-data-store`), and its notices cover it
      *Evidence:* build and package depend on sync-data-store; third-party-notices takes `data-store/dist/meta.json`; .vsix 1.4 MB to 2.5 MB.
- [x] e2e: the command, run as the Explorer runs it, fills the stores through the installed extension's bundle
      *Evidence:* e2e case: 32 passed, 0 failed; the nodes are A and B, the edge `links-to`, and a second run over a file adds nothing.
- [x] README, data-store README, `AGENTS.md` and the extension's README and CHANGELOG say so
      *Evidence:* AGENTS.md (diagram edge, vscode and data-store entries), data-store README, extension README and CHANGELOG updated.
- [x] 🔴 The conformance run is never touched
      *Evidence:* git diff: nothing under conformance/runtime/language/session/node-host.
- [x] Exit gate: clean-tree `npm run gate` (without `CI=true`), `npm run check-packages`
      *Evidence:* npm run gate: 14 of 14 pass on a clean tree; check-packages ok.
