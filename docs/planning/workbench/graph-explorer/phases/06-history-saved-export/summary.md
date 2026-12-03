---
kind: summary
status: complete
feature: graph-explorer
phase: 06-history-saved-export
---

# Phase 06 — History, saved queries and export: summary

**Branch:** `phase/graph-explorer/06-history-saved-export` · **Governed by:** ADR-017 D1, D7, D8 · **Checklist:** [checklist](checklist.md)

## What was delivered

**Run Again from History…** lists what was run or browsed this session, newest first. **Save the Statement as a Query…**, **Run a
Saved Query…** and **Delete a Saved Query…** keep statements by name in the workspace. **Export…** (a button on the results panel and
a command) writes the Table as CSV or JSON, the Graph as JSON, or the Graph as a PNG, to a file the user chooses. No host change,
nothing under `libs/runtime`.

## Decisions

1. **History is memory only, bounded at 100, and holds what the user ran or browsed.** An expansion is a query the explorer built from
   a click and is in the Log already, so it is not an entry. A statement run again moves to the front and is listed once.
2. **Saved queries live in `workspaceState`** behind a `Memento`-shaped interface, so the pure class is tested without VS Code. Stored
   data is read defensively (a damaged store reads as fewer queries, never an exception); names 1 to 80 characters, at most 200.
   Replacing a name in use needs the user's agreement (a modal), or `replace: true` from a script.
3. **Nothing runs unasked.** Picking an entry from history or the saved list is the user's run; the pick shows the statement.
4. **An export is what the panel shows.** The Table holds at most `rowLimit` rows, so the file does too, and the message says how many
   rows it left out. Values are written as stored: a cell starting with `=` is not defanged (documented in the README).
5. **A PNG comes from the webview, which is untrusted.** The extension asks for it (`png.request`), shows the Graph tab first, and
   writes it only if `pngPayload` accepts it: `data:image/png;base64,`, base64 only, at most 20 MB. A picture that does not arrive in
   5 seconds is a warning, not a hang.
6. **The commands that take a choice also take it as an argument** (`{format, path}`, `{name, statement, replace}`, a history index), so
   the e2e drives the real commands without dialogs.

## Not done, and why

- **Copy to the clipboard** was left out of the checklist's export: a file is what a user keeps. A later addition.
- **Rename of a saved query** (the checklist listed it): save under the new name and delete the old. Not built.
- **History across sessions.** Studio's is in memory too; saved queries are for keeping.

## For Phase 07

- Phase 07 packages the finished explorer: the .vsix holds `out/explorer/panel.js` and `schema-graph.js` (two Cytoscape copies); measure
  the packaged size and decide whether to share one bundle. The e2e that installs the .vsix already runs every explorer case, 38 now.

## Exit gate

`npm run gate` passed 14/14 on the second run. The first failed at the extension's manifest spec, which lists every contributed command
and had not been given the five new ones; fixed in the same phase.
