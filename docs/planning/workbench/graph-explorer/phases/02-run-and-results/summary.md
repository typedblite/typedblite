---
kind: summary
status: complete
feature: graph-explorer
phase: 02-run-and-results
---

# Phase 02 — Summary

**Result.** A user opens a store, puts the cursor in a statement in a `.tql` file and presses Ctrl+Enter (or clicks the Run lens), and
the answer opens beside the editor as **Log**, **Table** and **Raw**. The status bar shows the store and its transaction, with Begin,
Commit and Rollback. Underneath, the engine host answers with structure (ADR-017 D4), which Phase 04's graph needs. The Graph view is
Phase 04.

## Decisions

1. **`structured` is opt-in (ADR-017 D4, settled).** `Session.run(source, { structured: true })` adds `cells` beside `rows`; without it
   the answer is byte-identical, `cells` absent and not empty. Every existing suite passes with one edit made by the change itself:
   the operation-schema agreement test lists an example for each declared input, so `structured` went into `session.run`'s example.
2. **A cell is `entity | relation | attribute | value | type | text`.** A thing carries its own type and its `iid` (what `$x iid`
   pins); an attribute its type and value and **no iid**, since an attribute is identified by that pair (ADR-006).
3. **The explorer's logic is a private library, `@typedblite/explorer`** (no `vscode`, no DOM), with its own host types for the same
   reason the notebook has: the extension never imports the session package. `ExplorerSession`, `resultsOf`, `renderResults`,
   `statementAt` and the panel's messages are in it, tested without VS Code, and `host.test.ts` runs them over the real host bundle.
4. **The Table's columns follow the order the host answers them**, not the `select`'s. The engine answered `select $e, $r, $x` as
   `x, r, e`. Reading the `select` in the extension would define TypeQLite there (invariant 5), and changing the engine's order is
   a runtime change with conformance consequences, so it is recorded and left (see Deferred in the feature doc).
5. **A store's schema is every statement of the workspace's `.typeqlite` files, applied one by one, retrying what is refused until
   every statement applies or a whole pass applies none.** `session.open`'s `schema` runs one statement, and each file starts with its
   own `define`. The explorer does not know what depends on what, only that an order which works exists or does not; a failure names
   the file and the engine's reason.
6. **The row limit is client-side, 100 by default** (`typedblite.explorer.rowLimit`, 1 to 100,000): the Table shows that many rows and
   says how many it did not. Asking is cheap (Phase 00: 10,000 rows in 25 ms); drawing is the bound.
7. **The panel is a page with one nonce script and a Content Security Policy that allows nothing else**, painting `renderResults`'
   escaped HTML. A hostile value (`<script>`, an `onerror` image) is tested to stay text in every view. The script posts only what
   `isFromPanel` accepts.
8. **Nothing is written unless the user chose to (invariant 3).** `ExplorerSession` never begins, commits or runs anything by itself.
   A store opens only by a choice; a write in auto mode is permanent and the status bar says `auto`; a write inside Begin marks
   `manual*`.
9. **The e2e opens an empty in-memory store**, not the workspace's schemas: the e2e workspace holds deliberately invalid `.typeqlite`
   files for the language cases. Applying schema files is proven in `libs/explorer/test/host.test.ts` against the real host.

10. **`nx test` now type-checks the specs first, in every project that can.** The gate failed on a type error in `libs/explorer`'s host
    spec that vitest (which strips types) had passed. Eight projects' test targets did not depend on `typecheck`; they do now, and
    `tools/check-test-typechecks.mjs` (run by `npm run typecheck`) fails naming any that stops. `typedblite-runtime` has no
    `typecheck` target at all, so its specs are type-checked by nothing: exempt in the script, with the reason, and its own change.

## Results

- `libs/session`: 7 new specs (71 total); two mutations (dropping the iid, dropping an attribute's type) each fail one spec by name.
- `apps/engine-host`: 114 tests, 5 new; notebook 68, debugger 129 and the extension's 254 unit tests pass.
- `libs/explorer`: 49 specs, coverage floor met, including 7 against the real host (Rollback and Commit, a refusal, a split schema).
- e2e: 34 passed, 0 failed. Two new cases; a mutation to "run the first statement" fails the first by name.
- Not reachable from the extension API, so covered by unit test instead: the panel's DOM and pixels (`renderResults`), the status bar's
  text, and the keypress (the manifest's keybinding).
- Conformance untouched: nothing under `libs/conformance`, `runtime`, `language` or `node-host`.

## For Phase 03

- The schema view needs `schema.get` (no new host work) and a native tree view; the extension has none yet.
- The explorer session exists, so Phase 03 and later phases read through it. The graph (Phase 04) reads `cells`, whose `iid` is what an
  expansion pins.
- The Table's column order is the host's; the Graph does not depend on it.
