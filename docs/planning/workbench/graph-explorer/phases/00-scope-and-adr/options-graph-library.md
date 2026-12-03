---
kind: options
feature: graph-explorer
phase: 00-scope-and-adr
status: awaiting-decision
---

# Graph library and webview UI — the options

Open questions 3 and 4 of the [feature doc](../../graph-explorer.feature.md). Researched 2026-12-03; registry facts from `npm view`
the same day. **What is not verified is marked.** Requirements that decide it: the size bound (default about 100 nodes, a few thousand
at most, invariant 4); Studio's shapes (rounded rectangle, diamond, ellipse, gray role); zoom, pan, drag, highlight a neighbourhood,
search; the library ships inside the `.vsix` of an **MPL-2.0 open-source project** that anyone may fork and build.

## Cytoscape.js and Syncfusion Diagram

| | Cytoscape.js 3.35.0 | Syncfusion Diagram (`@syncfusion/ej2-diagrams` 35.2.12) |
|---|---|---|
| **License** | MIT. Nothing to register, nothing a contributor or a fork must do | Proprietary (`SEE LICENSE IN license`): the Syncfusion Community License or a commercial one. A key is registered in code per developer |
| **Who may use it** | Anyone | Community License: under $1M annual revenue, 5 or fewer developers, 10 or fewer employees; not government-funded bodies. Open-source use allowed **if you contact Syncfusion and register first** |
| **Fit with an open-source repository** | Clean: contributors, CI and forks build with no key | **The open question.** Each contributor who builds or runs it needs a license; CI needs a key as a secret; a fork that is not eligible cannot ship it. *Not verified:* whether Syncfusion's terms allow redistributing the library inside a published `.vsix` under a community license (their EULA governs; ask them in writing) |
| **Node shapes** | Rounded rectangle, diamond, ellipse and more are built in, styled by selectors | Built-in shapes and a rich node model (ports, labels, templates) |
| **Edges with labels** | Yes (role labels on `links` edges) | Yes (connectors with annotations) |
| **Zoom, pan, drag, select** | Built in | Built in, plus a scroll viewer and an overview/navigator control |
| **Highlight a neighbourhood** | `neighborhood()` and classes, a few lines | Selection and a custom style; no one-line equivalent that I found |
| **Search** | Query by selector (`node[label *= "x"]`) | Possible through the data source or API; no built-in graph search that I found |
| **Layouts** | Several built in or as extensions (force, breadthfirst, concentric, cose) | Hierarchical, radial tree, organizational chart, symmetric; fewer force-directed ones |
| **Scale** | Canvas, thousands of elements; a WebGL mode (preview since 3.31) for tens of thousands. Fine at the size bound | Needs **virtualization** switched on from about 100 nodes; a Syncfusion forum reply claims 6,000 nodes in 30 s (not a benchmark); users report trouble at 2,000 to 10,000 |
| **Rendering** | Canvas | SVG (DOM per node), which is why virtualization matters |
| **Weight** | One package, no dependencies. 5.8 MB unpacked on npm (the minified bundle is far smaller; *not measured here*) | 68 MB unpacked on npm, and it needs seven sibling `ej2-*` packages (base, data, lists, inputs, popups, buttons, navigations). Bundle size *not measured here*; the `.vsix` is 2.5 MB today |
| **Webview fit** | Plain JS, no framework, no CSS dependency | Wants its own CSS themes; works without a framework (EJ2 vanilla) but is built around its component model |
| **Tests** | The model and the expansion queries are pure functions; rendering is a thin layer driven by messages | Same, but the component's own license check and banner (an unregistered build shows a license notice) must be handled in the e2e |
| **Theming to VS Code** | Styles are ours, so VS Code theme variables apply directly | Ships Material/Fluent/Bootstrap themes; matching VS Code's theme means overriding CSS |
| **Support and maintenance** | Community, active (modified 2026-11-10), used widely in bioinformatics | Commercial vendor with paid support, frequent releases (modified 2026-11-18) |
| **Cost** | Free | Free if eligible under the Community License; otherwise per-developer commercial pricing |

## For the webview's other panes (question 4)

The webview needs a table (results), a tree-ish detail view and a few forms. Options: **plain DOM and TypeScript**, a **small
framework** (Preact or Lit), or **Syncfusion EJ2 controls** (Grid, TreeView, Dropdowns), which would also be what the diagram sits
beside.

| | Plain DOM + TypeScript | Preact or Lit | Syncfusion EJ2 controls |
|---|---|---|---|
| Dependencies | None | One small one | The same licensed suite, more packages |
| Table of rows | A hand-written virtualized table (a few hundred lines) | Same, with components | A ready Grid with sorting, filtering, paging, export |
| Bundle | Smallest | Small | Largest |
| License burden | None | None | The Diagram's, extended to every pane |
| Native feel in VS Code | Full control, VS Code's CSS variables | Same | Needs theming; looks like Syncfusion unless overridden |
| Testing | Messages and pure functions | Same | The component's DOM is its own |

The schema pane and the history pane are **native VS Code tree views**, not webview content, in every option.

## Recommendation

**Cytoscape.js with plain DOM and TypeScript.** It fits the size bound without virtualization, draws Studio's shapes natively, has
the neighbourhood and search operations as one-liners, takes the extension's theme directly, and is MIT, so nobody who clones the
repository needs a license, a key or a registration to build and test the `.vsix`.

**The deciding factor is the license, not the features.** Syncfusion Diagram is capable and well supported, and its extra controls
(Grid, overview) would save code. But a proprietary, per-developer, key-registered library inside an MPL-2.0 project's published
extension adds a registration step for every contributor and a condition on every fork, and whether a community license covers
redistributing it in the `.vsix` is a question only Syncfusion can answer. If that answer is yes in writing, and the table and
overview controls are worth the dependency, Syncfusion is a workable second choice; the data model and the message protocol this
feature is built around would not change, because rendering is the thin layer.

## What would change the recommendation

- Syncfusion confirms in writing that the `.vsix` may carry the library under the Community License, **and** the maintainer is
  eligible, **and** contributors may build without their own key. Then the choice is about features, and the Grid is the pull.
- The size bound is raised to tens of thousands of nodes. Then Sigma.js with Graphology (MIT, WebGL), or Cytoscape's WebGL mode, is
  the thing to measure.
