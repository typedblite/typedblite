---
kind: checklist
status: in-progress
feature: graph-explorer
phase: 02-run-and-results
---

# Phase 02 — Run and results

**Branch:** `phase/graph-explorer/02-run-and-results`, from `feat/graph-explorer` · **Opened:** 2026-12-03 ·
**Feature:** [TypeQLite Graph Explorer](../../graph-explorer.feature.md) ·
**Governed by:** [ADR-017](../../../../../architecture/adr-017-the-graph-explorer-reads-through-the-engine-host-and-draws-with-cytoscape.md)
D1, D4, D7, D8 · **Builds on:** [Phase 00](../00-scope-and-adr/summary.md)

**Goal.** A user runs a statement from a `.tql` file (a command, a CodeLens and Ctrl+Enter) against a store the explorer opened,
and sees the answer as **Log**, **Table** and **Raw** in a results panel, with a transaction control in the status bar. Underneath
it, the engine host answers with structure (ADR-017 D4), which Phase 04's graph needs. The **Graph** view is Phase 04.

## Process

- [x] Cut `phase/graph-explorer/02-run-and-results` from `feat/graph-explorer`
      *Evidence:* Cut at 367711f (PR #180 merged).
- [ ] Write this phase's decisions into `summary.md` as they are taken
- [ ] 🔴 **Every item below that a user can reach has an e2e case in this phase** (ADR-017 D8), or this checklist says why it cannot
- [ ] 🔴 The conformance run is never touched: nothing under `libs/conformance`, `libs/runtime`, `libs/language`, `libs/node-host`

## The host answers with structure (ADR-017 D4)

- [x] `Session.run` takes `{ structured: true }` and answers `cells` beside `rows`: each cell's kind, type, iid and, for an
      attribute or value, its value; `rows` is unchanged
      *Evidence:* session.ts: Cell, CellRow, RunOptions; cellsOf adds `cells` only when asked. libs/session/test/structured.test.ts (7 specs).
- [x] **Opt-in, so nothing else changes:** without the option the answer is byte-identical to before. The notebook's, the debugger's
      and the engine host's existing tests pass **unchanged**, with one exception made by the change itself: the operation-schema
      agreement test lists an example value for every declared input, so `structured` is added to `session.run`'s example
      *Evidence:* Session, host, notebook, debugger and extension suites pass (129, 71, 68, 244, 114); the one edited line is session.run's example in operations.test.ts.
- [x] `session.run` on the host takes `structured` and passes it through, on every transport; the operation's `inputSchema` and
      README name it
      *Evidence:* commands.ts, handlers.ts, operations.ts (validate: boolean or 'true'/'false', refused otherwise; inputSchema); both READMEs; apps/engine-host/test/structured.test.ts.
- [x] Specs over every kind of cell (entity, relation, attribute, value, type), over a row that mixes them, and over a write that
      answers rows; *Checked to fail:* a spec that stops carrying the iid or the attribute's type fails by name
      *Evidence:* Entity, relation, attribute, value, type, a mixed row, a write, a refusal. Mutations killed by name: dropping the iid, and the attribute's type.

## The results model (pure, ADR-017 D7)

- [x] A library with no `vscode` and no DOM import that turns a run's answer into the **Log** lines (the engine's facts and the
      statement), the **Table** (columns in the order the statement selected, a row per answer, a `fetch`'s documents), and the **Raw**
      JSON; a refusal is its own state, shown, never thrown
      *Evidence:* libs/explorer (@typedblite/explorer, private): host-types.ts, results.ts (resultsOf, cellText), protocol.ts (ToPanel, FromPanel, isFromPanel). No vscode or DOM import. Columns follow the host's answer order, recorded as a limitation.
- [x] Specs, with fixtures from a real host run, for each view and for a refusal; the row limit's "N more not shown" line
      *Evidence:* results.test.ts and protocol.test.ts, 13 specs over runs.json captured by fixtures/capture.mjs from the built host: every view, a refusal, a fetch, a define, 151 rows against the limit of 100 (51 hidden); coverage floor met.

## The extension

- [ ] An explorer session: **open a store** (in-memory with the workspace's schema applied, or a file) and close it, one session
      per store, through the engine host, never importing it
- [ ] **Run** on the statement under the cursor: a command, a CodeLens on each statement and Ctrl+Enter, the statement found by the
      host's `statement.locate`
- [ ] A results panel (a webview, plain DOM) with **Log**, **Table** and **Raw**, driven by a message protocol the panel and the
      extension share
- [ ] **Transaction control in the status bar:** auto or manual always shown; Begin, Commit and Rollback; a `*` for uncommitted
      changes (invariant 3)
- [ ] 🔴 **Nothing is written unless the user chose to write** (invariant 3): a read never opens a write, the mode is always visible
- [ ] e2e: open a store, run a read from a `.tql` file, and assert the panel's model through its messages (Log has the statement,
      Table the rows and columns, Raw the JSON); run a write in manual mode and see it gone after Rollback and present after Commit

## Close

- [ ] Docs: `AGENTS.md`, the extension README and CHANGELOG, the engine-host README
- [ ] Exit gate: clean-tree `npm run gate` (without `CI=true`), `npm run check-packages`, coverage floor
- [ ] `summary.md`; feature-doc Phase Plan row 02 → Complete with link
- [ ] PR into `feat/graph-explorer`, CI and PR title, merge
