---
kind: summary
status: complete
feature: doc-ingest
phase: 05-packaging
---

# Phase 05 — Summary

**Result.** The `.vsix` carries the data store, so *Ingest Documentation* works from the installed extension with nothing else
installed, and an e2e case proves it in a real VS Code.

## Decisions

1. **The editor's bundle is ESM (`dist/main.mjs`), not CommonJS like the engine host's.** `main.ts` decides whether it is the process
   entry point from `import.meta.url`, which a CommonJS bundle lacks. A `createRequire` banner gives the bundled CommonJS packages
   (Nest, Express) their `require`. `node:sqlite` stays external.
2. **The two schema files ship beside it** (`dist/`, then `out/data-store/`): the library reads them from its own directory first.
   Missing, the process refuses with a message naming the build defect, which is how this was found.
3. **The extension's default binary is `out/data-store/main.mjs`**; `typedblite.dataStore.path` still overrides it (a checkout's
   `out/main.js` works).
4. **The e2e does not click "Create project" or read the notification**: neither is reachable from the extension API. It runs the
   command with the clicked folder as the Explorer does, then reads the stores with the installed bundle's CLI. The no-project path
   and the report text are covered by `ingest.test.ts`.
5. **The `doc-graph-docs` guide is not written here**: that is another feature's work; this phase's docs are the READMEs and `AGENTS.md`.

## Results

- `bundle.test.mts`: the bundle ingests 2 files as a sidecar from another working directory (nodes 2, edges 1).
- e2e: 32 passed, 0 failed, the new case among them. `.vsix` 1.4 MB to 2.5 MB.
- Conformance untouched.
