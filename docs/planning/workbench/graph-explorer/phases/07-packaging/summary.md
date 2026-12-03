---
kind: summary
status: complete
feature: graph-explorer
phase: 07-packaging
---

# Phase 07 — Packaging, the package-only e2e, and docs: summary

**Branch:** `phase/graph-explorer/07-packaging` · **Governed by:** ADR-017 D8 · **Checklist:** [checklist](checklist.md)

## What was delivered

The explorer was already built into the `.vsix` by Phases 03 to 06 (`out/explorer/panel.js`, `out/explorer/schema-graph.js`, Cytoscape in
the notices). This phase measured it, added the one e2e case that needs the finished package, and made the docs and the project
overview name the explorer.

## Measurements (`nx run typeqlite-vscode:package`, 0.3.4)

| What | Size |
| ---- | ---- |
| `.vsix` | 2.79 MB |
| Unpacked | 10.3 MB (the engine host's sidecar 3.4 MB, the data store 3.8 MB) |
| `out/explorer/panel.js` | 458 KB, minified |
| `out/explorer/schema-graph.js` | 453 KB, minified |
| `ThirdPartyNotices.txt` | 407 KB, names `cytoscape@3.35.0` |

## Decisions

1. **The two Cytoscape copies stay.** Sharing one would add a third script file and a load order to two panels that each have one
   nonce script, to save about 450 KB of a 10 MB install and well under 200 KB of the 2.8 MB download. Revisit if a third webview
   needs Cytoscape.
2. **The package-only e2e asserts the files and a bound, not the pixels:** both scripts exist in the installed copy, are between
   100 KB and 700 KB (Cytoscape is in, the bundle was minified), ship no source map, the notices name Cytoscape, and a run opens the
   panel from that folder. The bound is a tripwire for a build that forgot `--minify`.
3. **Conformance was checked, not assumed:** `nx run typedblite-conformance:report` gives 1742 of 1756 (1 fail, 12 deviations, 1 n/a),
   as before the feature. The feature changed no source under `libs/runtime`, `libs/language`, `libs/node-host` or `libs/conformance`;
   the only changes there are specs and typecheck targets (#183).

## Exit gate

`npm run gate` passed 14/14 on the first run, with 39 e2e cases against the packaged `.vsix`.

## For whoever opens the `feat/graph-explorer` → `main` PR

Not opened: that PR was not authorized. The feature is complete against its Definition of done; every item is ticked with where it is
proven. Deferred items stay in the feature doc (column order, flat schema tree and Find, node positions across an expansion), plus from
Phase 06: copy to the clipboard, renaming a saved query. The extension version and CHANGELOG are still `[Unreleased]`.
