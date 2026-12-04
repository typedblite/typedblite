---
kind: summary
status: complete
feature: doc-graph-explorer
phase: 03-filter-search-open
---

# Phase 03 — Summary

**Result.** The panel filters by facet, searches the content, shows a document's detail with its neighbours, and opens its file. The
extension computes what shows, what is highlighted and what is selected; the panel applies it and reports back.

## What was built

| Part | What |
| ---- | ---- |
| Facets | `facets.ts`: the options a graph offers (name, values, counts) and the filter (every chosen name must match, any of its values). A facet name never seen before is offered like any other |
| Search | `search.ts`: `document.search`; a store refusal is returned with its reason, other errors are thrown |
| Focus | `focus.ts`: the search keeps what the filter keeps |
| Detail | `detail.ts`: facets and in/out neighbours with edge labels, among the nodes read |
| Path check | `project-file.ts`: refuses absolute (POSIX, drive, UNC), `..`, empty and NUL paths (invariant 4) |
| Protocol, panel, register | `filter`, `search`, `select`, `open` from the webview, validated as untrusted; four hidden commands run the same handlers for the e2e |
| Reader | `document.get` and `document.search` join the four reads; still queries only |
| e2e | One case: filter, search, filter narrowing the search, a refused search, detail with neighbours, open file. 42 passed; unit 324 passed |

## What did not hold, or is still open

- **The e2e found a real bug the unit fake hid:** `limit` was sent beside `criteria` and the store answered `INVALID_INPUT`. It now goes inside the criteria. The unit fake does not validate input shape; the e2e is the check for that.
- **No pixel check**, as in Phase 02.
- Search reads at most the limit it asks for; `total` tells a page from the whole.

## For Phase 04

Other graphs in the store (a picker over `graph.list`, neutral styling for unknown labels), the 5,000-node bound measured at scale, and ADR-018 D6 (the edge scan).
