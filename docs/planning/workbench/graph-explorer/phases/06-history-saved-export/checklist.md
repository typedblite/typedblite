---
kind: checklist
status: complete
feature: graph-explorer
phase: 06-history-saved-export
---

# Phase 06 — History, saved queries and export

**Branch:** `phase/graph-explorer/06-history-saved-export`, from the tip of Phase 05 (merged into `feat/graph-explorer` by #185) ·
**Opened:** 2026-12-03 · **Feature:** [TypeQLite Graph Explorer](../../graph-explorer.feature.md) ·
**Governed by:** [ADR-017](../../../../../architecture/adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md)
D1, D7, D8 · **Builds on:** [Phase 05](../05-exploring/summary.md)

**Goal.** The statements a user ran this session can be found and run again (history); statements worth keeping are saved by name in
the workspace and run again later; and an answer leaves the explorer as CSV, JSON, the graph as JSON, or a PNG of the graph. Nothing
here runs a statement the user did not choose, and nothing leaves the machine.

## Process

- [x] Cut `phase/graph-explorer/06-history-saved-export` from the tip of Phase 05
- [x] Write this phase's decisions into `summary.md` as they are taken
- [x] 🔴 Every item below that a user can reach has an e2e case in this phase (ADR-017 D8), or this checklist says why it cannot
- [x] 🔴 The conformance run is never touched: nothing under `libs/conformance`, `libs/runtime`, `libs/language`, `libs/node-host`
- [x] 🔴 Nothing is written unless the user chose to write (invariant 3): re-running a history entry or a saved query is a run the user
      asked for, never automatic, and it shows the statement before it runs when it is not a read

## The pure functions (ADR-017 D7)

- [x] `History`: bounded (100), newest first, an identical statement run again moves to the front instead of repeating; expansions
      are not entries; specs, and the bound is *checked to fail*
- [x] `SavedQueries` over a `Memento`-shaped store: save, replace by name after the caller confirms, delete (rename: not built, see the summary), list sorted;
      names 1 to 80 characters, a statement not empty, at most 200; corrupt stored data reads as empty and never throws; specs
- [x] `tableToCsv`, `tableToJson`, `graphToJson`: CSV per RFC 4180 (quotes, commas, newlines, CRLF); a fetch's documents in the
      JSON; specs on the model shapes (a real-host answer and a CSV round-trip parser were not written: the e2e exports a real answer and reads the file back)
- [x] The export filename and a PNG data URL are validated: only `data:image/png;base64,` and at most 20 MB is written

## The extension

- [x] History: a command to pick an earlier statement and run it again; recorded for every statement run or browsed from the
      explorer
- [x] Saved queries in `workspaceState`: save the statement at the cursor, run, delete
- [x] Export: a command and an *Export…* button on the panel for CSV, JSON, graph JSON and PNG, to a file (the clipboard was left
      out: a file is what a user keeps, and the clipboard is a later addition)
- [x] e2e: history after three runs and re-running one; save, list, run and delete a saved query and see it persist in workspace
      state; export CSV and JSON to a file and read them back; export the PNG if the webview answers, or this says why not

## Close

- [x] Docs: `AGENTS.md`, the extension README and CHANGELOG
- [x] Exit gate: clean-tree `npm run gate` (without `CI=true`), `npm run check-packages`, coverage floor
- [x] `summary.md`; feature-doc Phase Plan row 06 → Complete with link
