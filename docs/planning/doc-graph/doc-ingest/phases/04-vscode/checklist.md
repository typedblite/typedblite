---
kind: checklist
status: in-progress
feature: doc-ingest
phase: 04-vscode
---

# Phase 04 — VS Code

**Branch:** `phase/doc-ingest/04-vscode`, from `feat/doc-ingest` · **Opened:** 2026-12-03 ·
**Feature:** [Documentation Ingest](../../doc-ingest.feature.md) · **Builds on:** [Phase 03](../03-graph/summary.md)

**Goal.** The extension gets a data-store client shaped like its engine-host client, an *Ingest documentation* command on the palette
and on the Explorer's context menu (a folder and a `.md` file), and shows the report. Packaging into the `.vsix` is Phase 05.

## Process

- [x] Cut `phase/doc-ingest/04-vscode` from `feat/doc-ingest`
      *Evidence:* Cut from feat/doc-ingest at e6b5a2b.
- [x] Write this phase's decisions into `summary.md` as they are taken
      *Evidence:* Decisions are in summary.md; 4 links-apart, 5 create-project button
- [x] The data-store binary takes `--root <directory>` (the sidecar client cannot set a cwd or an environment), tested through the binary
      *Evidence:* root-flag.test.mts spawns out/main.js --sidecar --root from another cwd: 3 pass (names the project, none without it, refused without a directory).
- [x] A `DataStoreClient` in the extension: lazy start, one process per project root, injectable, never imports the data-store
      *Evidence:* data-store-client.ts: 7 tests (lazy, one process per root, concurrent starts, probe errors, dead process, stop)
- [x] *Ingest documentation* on the palette (workspace `docs/` when it exists, else a folder picker) and on the Explorer menu for a folder and for `.md`
      *Evidence:* ingest.ts runIngest + register.ts; manifest: palette command, explorer/context for a folder and for .md; 8 tests
- [x] The report is shown (output channel plus a one-line summary); no-project and host-unavailable are explained, not thrown
      *Evidence:* summaryLine/formatReport tested; register shows notification + output channel; no-workspace offers Create project
- [x] Decide the link-noise question (links to files outside the corpus) and record it
      *Evidence:* Decision 4: links counted apart, listed last; Deferred item updated
- [x] Manifest, extension README and CHANGELOG updated; manifest test covers the commands and menus
      *Evidence:* manifest test has 3 new cases; README section and CHANGELOG added
- [x] 🔴 The conformance run is never touched (nothing under `libs/conformance`, `runtime`, `language`, `session`, `node-host`)
      *Evidence:* git diff: nothing under conformance/runtime/language/session/node-host.
- [x] Exit gate: clean-tree `npm run gate`, coverage floor, `npm run check-packages`
      *Evidence:* npm run gate: 14 of 14 pass on a clean tree (VS Code e2e, coverage floor included); check-packages ok; conformance untouched.
