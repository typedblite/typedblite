---
kind: summary
status: complete
feature: graph-explorer
phase: 05-exploring
---

# Phase 05 — Exploring: summary

**Branch:** `phase/graph-explorer/05-exploring` · **Governed by:** ADR-017 D1, D5, D7, D8 · **Checklist:** [checklist](checklist.md)

## What was delivered

Right-click a node in the Graph and load more: its **attributes**, the **relations** it plays in, or a relation's players (**links**),
for that node or for every node of its type. Double-click for its **detail** (attributes, relations with its role, a relation's
players) beside the graph. **Browse** the instances of a type from the palette or from the search icon on a type in the schema tree.
Every expansion is a read, takes at most `rowLimit` rows, and the Log shows the exact statement and what it did not load. No host
change, nothing under `libs/runtime`.

## Decisions

1. **An expansion is a query that already states its edges.** Each statement selects exactly the variables `answerGraph` needs (a
   thing and its attribute; a relation, a role and a player), so the Phase 04 rules draw the right edges and there is no second graph
   builder. The note at the end of Phase 04's summary (give the builder the pinned node) was not needed.
2. **A node is pinned by its iid, a type by its name, and neither is ever interpolated unchecked.** An iid must match `0x…` hex and a
   type a plain label, or the expansion is refused and shown as refused. A store whose type names are not plain labels cannot be
   expanded by type; it can still be expanded by node.
3. **The limit is one past what is shown.** The statement asks for `limit + 1` rows, so the Log can say "stopped at N row(s), more
   exist" without loading them. The limit is the existing `typedblite.explorer.rowLimit`; the node bound is `nodeLimit`, and what
   falls past it is added to `hiddenNodes`. A node that was hidden and later arrives in an expansion is not recognised as the same
   one, so the hidden count can overstate; it never understates.
4. **An expansion is a read, proven three ways:** every statement is `match … select … limit` with no write keyword (spec); the
   session never opens a transaction or marks one (spec); and against the real host in manual mode nothing is uncommitted and
   nothing is written after Rollback.
5. **Expansions and details change the model one after another** (a queue in the extension), so two clicks never interleave their
   merges.
6. **The panel does not redraw a graph that did not change.** A detail changes the Log only; redrawing would reset the user's zoom
   and place. When the graph does grow, Cytoscape lays it out again (its positions are not kept: a limitation).
7. **The detail is three queries** (attributes, relations, and for a relation its links), each in the Log, shown beside the graph as
   escaped HTML. The Cytoscape canvas is resized when the detail opens, which the first smoke test showed it needed.
8. **Browse is an ordinary run.** `match $x isa <type>; select $x; limit N;` goes through `run`, so it is in the Log, in the Table and
   in the Graph, and can be copied; it works for attribute types too.

## Not done, and why

- **Keeping node positions across an expansion**, and an incremental `add` message instead of a full model. Re-laying out a graph
  of at most a few hundred nodes is cheap; revisit if users lose their place. Recorded in the feature doc's Deferred list.
- **The context menu, the double-click and the inline tree icon** are not reachable from the extension API. The commands they call are
  e2e's; the menu and the posted message were exercised in a real browser.

## For Phase 06

- History and saved queries hold *statements*; an expansion's statement is in the Log already, so history can read the Log lines
  that start with `match`. Decide whether an expansion is a history entry (recommended: no, only what the user ran or browsed).
- Export has two things to export: the Table (JSON, CSV) and the graph (the model as JSON). The graph model is already plain data.
