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
- [ ] Write this phase's decisions into `summary.md` as they are taken
- [x] The data-store binary takes `--root <directory>` (the sidecar client cannot set a cwd or an environment), tested through the binary
      *Evidence:* root-flag.test.mts spawns out/main.js --sidecar --root from another cwd: 3 pass (names the project, none without it, refused without a directory).
- [ ] A `DataStoreClient` in the extension: lazy start, one process per project root, injectable, never imports the data-store
- [ ] *Ingest documentation* on the palette (workspace `docs/` when it exists, else a folder picker) and on the Explorer menu for a folder and for `.md`
- [ ] The report is shown (output channel plus a one-line summary); no-project and host-unavailable are explained, not thrown
- [ ] Decide the link-noise question (links to files outside the corpus) and record it
- [ ] Manifest, extension README and CHANGELOG updated; manifest test covers the commands and menus
- [ ] 🔴 The conformance run is never touched (nothing under `libs/conformance`, `runtime`, `language`, `session`, `node-host`)
- [ ] Exit gate: clean-tree `npm run gate`, coverage floor, `npm run check-packages`
