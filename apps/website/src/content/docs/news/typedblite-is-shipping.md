---
title: TypeDBLite Is Shipping
description: TypeDBLite is now open source. The code is public on GitHub under MPL-2.0, six packages are on npm, and the TypeDBLite Workbench extension for VS Code is on Open VSX.
date: 2026-11-30
sidebar:
  label: TypeDBLite Is Shipping
---

**November 30, 2026.** TypeDBLite, an open-source engine that runs TypeDB's data model and the TypeQL query language
inside your own process, is now publicly available. The source code is on GitHub under the MPL-2.0 license, the
engine and its tools are published to npm, and the TypeDBLite Workbench extension for VS Code is on Open VSX.

TypeDBLite is a TypeScript engine over SQLite. It keeps what makes TypeDB worth using, the polymorphic type model,
schema-first design and TypeQL, and removes the server. It runs on Node.js with the built-in `node:sqlite`, and in
a browser on WASM SQLite, with no native binary to install.

> "After extensive testing — including TypeDB conformance, unit, integration and end-to-end test suites — and a
> significant investment in documentation, I'm excited to announce the open-source launch of TypeDBLite. It plays a
> pivotal role in my daily workflow, and I've received a lot of interest from other developers looking to enhance
> their own productivity with its comprehensive feature set."
>
> — Dave Jackson, creator of TypeDBLite

## What is available today

### The source, on GitHub

The repository at [github.com/typedblite/typedblite](https://github.com/typedblite/typedblite) holds the engine, the
language tooling, the command line, the VS Code extension, the browser playground, the sync demo and this site. It
is released under the [Mozilla Public License 2.0](https://github.com/typedblite/typedblite/blob/main/LICENSE).
[Contributing](/project/contributing/) explains how to build it, test it and send a change.

### Six packages, on npm

The packages are released together, at one version, `0.3.4` at the time of writing.

| Package | What it is |
| --- | --- |
| [`@typedblite/runtime`](https://www.npmjs.com/package/@typedblite/runtime) | The engine: storage on SQLite, the change log, replication and search |
| [`@typedblite/language`](https://www.npmjs.com/package/@typedblite/language) | The TypeQLite grammar, syntax tree and language services |
| [`@typedblite/session`](https://www.npmjs.com/package/@typedblite/session) | Sessions over the engine: transactions, restart and the statement classifier |
| [`@typedblite/node-host`](https://www.npmjs.com/package/@typedblite/node-host) | The Node host adapter that an application's repositories are written against |
| [`@typedblite/content-revision`](https://www.npmjs.com/package/@typedblite/content-revision) | Revision identifiers |
| [`typedblite`](https://www.npmjs.com/package/typedblite) | The command line: a REPL and a file runner |

[Versions and compatibility](/guide/compatibility/) says what a version number promises.

### TypeDBLite Workbench, on Open VSX

[TypeDBLite Workbench](https://open-vsx.org/extension/typedblite/typedblite-workbench) brings TypeQLite, the TypeQL
dialect TypeDBLite speaks, to VS Code and to editors that install from Open VSX. It runs the same grammar and rules
as the engine, so what it reports is what the engine would say:

- Diagnostics as you type, go to definition, find references, hover, completion, rename and quick fixes, across
  every schema file in the workspace.
- Notebooks: a Markdown file whose TypeQL blocks run as cells, with each answer printed beneath.
- A debugger that records each statement and lets you step forward and back through what it did.

[The extension's page](/tools/vscode/) covers everything it does, and what it does not do yet.

## Measured, not claimed

TypeDBLite is checked against TypeDB's own behavior specification. It passes **1,742 of its 1,756 scenarios**. Of
the 14 it does not pass, 12 also fail on a live TypeDB server, one is a known failure, and one does not apply.
[The conformance report](/guide/conformance/) gives the method and every result, and says how to run it yourself.

## Try it now

You need Node.js 22.16 or later. Run a statement with nothing to install:

```bash
npx typedblite --exec 'define entity person, owns name; attribute name, value string;'
```

Or add the engine to a project:

```bash
npm install @typedblite/runtime
```

To skip installing anything, open [the notebook](/try/), [the playground](/playground/) or
[the sync demo](/sync-demo/) in your browser. [Getting started](/guide/getting-started/) and the
[five-minute tour](/guide/five-minute-tour/) are the next steps.

## What it does not do yet

TypeDBLite is a young project and says so plainly. [Known limitations](/guide/known-limitations/) lists what it does
not support, with the source of each gap. Bug reports and real use cases are welcome on
[GitHub](https://github.com/typedblite/typedblite/issues).

## Next on the roadmap

Next up is a live data Graph Explorer, a compelling addition to the TypeDBLite Workbench extension for VS Code, which
already includes a complete TypeQLite Language Server Protocol (LSP) implementation, a debugger, and Jupyter-like
Markdown notebooks with executable cells. The Graph Explorer will mark the final milestone for version 1.0.0 of
TypeDBLite.

## About TypeDBLite

TypeDBLite runs TypeDB's data model and TypeQL inside your own process: a TypeScript engine over SQLite, on Node.js
and in the browser, with offline-first replication between stores. It is open source under MPL-2.0.

TypeDBLite is an independent project, built on the work of [TypeDB](https://typedb.com) with thanks. It is not
affiliated with, sponsored by, or endorsed by TypeDB Ltd.
