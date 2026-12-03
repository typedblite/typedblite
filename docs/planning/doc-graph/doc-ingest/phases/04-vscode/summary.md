---
kind: summary
status: complete
feature: doc-ingest
phase: 04-vscode
---

# Phase 04 — Summary

**Result.** The extension has *TypeDBLite: Ingest Documentation* on the palette and on the Explorer's context menu for a folder and a
`.md` file. It runs the data store's `documentation.ingest` over a sidecar process of its own and shows the report. Bundling the
data store in the `.vsix`, the e2e cases and the user-facing docs are Phase 05.

## Decisions

1. **The extension names the project with `--root`.** `SidecarClient` accepts a command and arguments only, with no working
   directory and no environment, so the data-store binary takes `--root <directory>` after `--sidecar`, `--mcp` or `--repl` and
   treats it as `DATA_STORE_ROOT`. Tested through the built binary from another working directory.
2. **A `DataStoreClient` shaped like `HostClient`**, one process per project root (a store belongs to one project and a running
   sidecar cannot change root), started lazily, one start at a time per root, a dead process forgotten so the next request starts a
   new one. It reuses `HostClient`'s error types and node probe. The Phase 01 explorer reuses it, as the feature doc planned.
3. **The binary is `out/data-store/main.js`, or `typedblite.dataStore.path`.** Phase 05 puts the bundle there; until then the setting
   is how a checkout runs it.
4. **Links to no known document are counted apart from problems.** The data store's report is unchanged. The notification warns
   for malformed front matter, unknown kinds, invalid facet names, unresolved references and files not stored, and says only
   "N links to no known document" for links; the output channel lists them last with file and line. On `docs/` all 51 are links to
   files outside it, so counting them as problems would warn on every ingest. The Deferred item stays open with its trigger.
5. **A folder that is not a project gets an error with a button**, not a silent failure: `no-workspace` is recognised and **Create
   project** runs `data-store init <root>`.
6. **Palette default** is the first workspace folder's `docs/` when it exists, else a folder picker; the Explorer always uses the
   clicked item, made project-relative with forward slashes (Phase 00 decision 5).

## Results

- Extension unit tests: 244 pass, coverage floor met. `src/data-store/register.ts` (the `vscode.window` calls) is excluded by name,
  with the pointer to the e2e case Phase 05 adds; the decisions it carries are in `ingest.ts`, which is covered.
- `--root`: 3 tests through the built binary. Smoke on a copy of `docs/` over `--sidecar --root`: 130 files, 130 nodes, 463 edges,
  0 malformed, 0 unknown kinds, 5 references, 51 links.
- Conformance untouched (nothing under `libs/conformance`, `runtime`, `language`, `session`, `node-host`).

## For Phase 05

- `esbuild.mjs` / `project.json` must put the built data-store at `out/data-store/main.js` (its `node:sqlite` and workspace
  dependencies are why it is bundled, not copied); `check-packages` and the `.vsix` size need a look.
- e2e: install the `.vsix`, open a workspace with `.data/project.json` and `docs/`, run the command, check the output channel and the
  stored graph; and one without a marker for the **Create project** path.
- README/AGENTS/docs for the extension command and `--root`.
