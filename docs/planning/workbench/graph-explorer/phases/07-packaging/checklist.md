---
kind: checklist
status: complete
feature: graph-explorer
phase: 07-packaging
---

# Phase 07 — Packaging, the package-only e2e, and docs

**Branch:** `phase/graph-explorer/07-packaging`, from `feat/graph-explorer` at the Phase 06 merge (#186) · **Opened:** 2026-12-03 ·
**Feature:** [TypeQLite Graph Explorer](../../graph-explorer.feature.md) · **Governed by:** ADR-017 D8 · **Builds on:**
[Phase 06](../06-history-saved-export/summary.md)

**Goal.** The explorer ships in the `.vsix` as built, is measured, and the docs and project overview name it. Every earlier phase
already has its own e2e; this adds only what needs the finished package.

## Items

- [x] Package (`nx run typeqlite-vscode:package`) and record the `.vsix` size and each webview script's size
- [x] Decide whether the two Cytoscape copies are shared, with the numbers
- [x] e2e: the installed extension holds both webview scripts, minified, no source maps, and `ThirdPartyNotices.txt` names Cytoscape
- [x] `README.md` (Studio row no longer "proposed"), `AGENTS.md` (done in Phases 02-06), `docs/memories/project-overview.md` name the explorer
- [x] Feature doc: Definition of done ticked item by item with where each is proven; Phase Plan row 07
- [x] 🔴 The conformance run is unchanged (nothing under `libs/runtime`, `libs/conformance`, `libs/language`, `libs/node-host` changed in the
      whole feature: `git diff` of `main...feat/graph-explorer` for those paths, run now)
- [x] Exit gate: clean-tree `npm run gate` (without `CI=true`)
- [x] `summary.md`
