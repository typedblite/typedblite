# TypeDBLite playground

Try TypeQLite in a browser, with nothing to install. The engine is TypeDBLite on WASM SQLite, running in a Web
Worker. Each run starts from an empty in-memory database, and nothing leaves the page.

```bash
npm run playground                       # then open http://127.0.0.1:4400
```

## Using it

Pick an example or write a program, then press **Run** (or <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Enter</kbd>).
**Copy link** puts the whole program in the URL after `#code=`, so a link reproduces a run exactly, and no
server holds it.

The editor is [Monaco](https://microsoft.github.io/monaco-editor/), with the **real TypeQLite language server**
behind it over LSP, in a worker. It is the server the VS Code extension runs, so you get what the extension gives:
errors underlined as you type, completion (<kbd>Ctrl</kbd> + <kbd>Space</kbd>), hover, go to definition
(<kbd>F12</kbd>) and references, rename (<kbd>F2</kbd>), quick fixes, an outline, folding, formatting
(<kbd>Shift</kbd> + <kbd>Alt</kbd> + <kbd>F</kbd>), and names colored by what they resolve to.

A program is a list of statements. The page splits it with the language library's own parser, so a `define`
block with many definitions is one statement. **A statement that follows a write or a query ends with `end;`.**
In TypeQL 3, a `match` after an `insert` is the next stage of the same pipeline, not a new query, and the page
says so in its footer.

- A program with a syntax error anywhere runs nothing, and the error names its line.
- A statement that fails stops the run there. The error names its line, with a **Go to line** button.
- A write also shows what it inserted, and the engine's own notes: what was written, and why an answer was empty.
- At most 1,000 rows of an answer are drawn; the rest are counted.
- A run that takes longer than 10 seconds is ended, by terminating its worker, and the next run starts a fresh one.

## On a TypeDB server, in development

In the website's dev server (`astro dev`), the toolbar also offers **Run on: TypeDB**, so the same program can be run
on a real TypeDB 3.x and compared with TypeDBLite. Start both with one command:

```bash
npm run dev:typedb -- --site             # TypeDB in Docker, the data store, and the website; then open /playground/
```

or, with a TypeDB server already up, `npm exec nx -- run website:dev`. The dev server runs the program, not the page:
`src/dev/typedb-dev.ts` is middleware at `/__typedb` (`GET /status`, `POST /run`) that `astro dev` mounts
(`apps/website/src/integrations/typedb-dev.mjs`), so the TypeDB login never reaches the browser. It reads
`TYPEDB_URL` (`http://localhost:8000`), `TYPEDB_USERNAME`, `TYPEDB_PASSWORD` and `TYPEDB_PLAYGROUND_DATABASE`.

- **Each run deletes and makes again the database `typedblite_playground`**, so it starts from nothing, as in the
  browser. It refuses to use the data store's database (`TYPEDB_DATABASE`).
- The answer is drawn as the browser's is (`runProgramAsync` in `src/run.ts`, over `@typedblite/typedb-server`). A thing
  shows TypeDB's own iid (`entity:person:0x1e00…`), and the notes are the adapter's, not the engine's.
- Runs go one at a time. Stop ends the wait for the answer; the server may still finish the run. A run may take 60 s.
- The middleware refuses a request from another origin and anything but JSON, and binds wherever `astro dev` binds
  (loopback unless it is given `--host`).
- The page asks only when the dev server gave it the endpoint (`data-typedb`); the built site has none, and its
  smoke test checks it never asks. When TypeDB is not reachable, the choice is shown disabled, with the reason.

## How it is built

| File | What it is |
| --- | --- |
| `src/run.ts` | `runProgram(source, open)`: split, classify (schema, write or read, from the AST), run, describe as plain data. Runs on `node:sqlite` in the unit tests and on WASM in the page |
| `src/worker.ts` | The engine in a worker: `initWasmSqlite`, then a fresh `:memory:` interpreter per run |
| `src/runner-client.ts` | Runs programs in the worker one at a time, and ends one that does not finish |
| `src/typedb-runner.ts` | The page's side of **Run on: TypeDB**: asks the dev server about its TypeDB and runs programs there |
| `src/dev/typedb-dev.ts` | The dev server's side: the `/__typedb` middleware, run on TypeDB through `@typedblite/typedb-server`. Node only; never bundled into the page |
| `src/share.ts` | A program in a URL hash |
| `src/editor.ts` | The Monaco editor, and Monaco's own LSP client pointed at the language worker |
| `src/language-server.ts` | `serve(connection)`: `startLanguageServer` over `createTypeQLiteServices`, the extension's server |
| `src/language-worker.ts` | That server in a worker, over `vscode-languageserver/browser` |
| `src/highlighting.ts` | The base coloring a tokenizer can do from text (keywords, strings, comments), built from the language package's `KEYWORD_SCOPES`, and the light and dark themes |
| `src/main.ts`, `src/app.html`, `src/app.css`, `src/index.html` | The page. `app.html` is the markup and `app.css` the styles (scoped to `.pg`, colors from `--pg-*` custom properties): `index.html` is the standalone page around them, and the website's `/playground/` is a Starlight page around the same two files. `scheme.ts` follows the host page's `data-theme`. Everything drawn from a program's output goes in through `textContent` |
| `src/examples.ts` | Three examples, each run by a test |
| `build.mjs` | esbuild bundles the page and worker into `.build/`, with `sqlite3.wasm`. Every URL is relative |

It imports only the public packages, `@typedblite/runtime` (the browser entry, chosen by the bundler's `browser`
condition) and `@typedblite/language`.

**Why Monaco's own LSP client.** Monaco 0.57 ships one (`lsp.MonacoLspClient`, with `createTransportToWorker`),
which wires completion, hover, definition, references, rename, code actions, symbols, folding, formatting, semantic
tokens and diagnostics to a server. It speaks to `vscode-languageserver/browser` as it is. The alternative,
`monaco-languageclient`, replaces Monaco with the `monaco-vscode-api` stack, which is a much bigger dependency tree
for nothing this page needs. Two build details follow from how Monaco is packaged: its `exports` map rewrites
`monaco-editor/<x>.js` to `esm/vs/<x>.js`, so the core API is `monaco-editor/editor/editor.api.js`, and its LSP
client lives outside `esm/vs`, where no public subpath reaches it, so `build.mjs` aliases it and
`tsconfig.client.json` maps its types.

## The notebook

`try.html` (and the website's `/try/`) is a notebook: `docs/guides/try-it.tql.md`, the TypeQLite half of the five-minute tour, with
each code block an editor you can run (ADR-013). It is the same file VS Code opens as a notebook, and `build.mjs` turns it into
`try-data.json` (prose as Markdown, cells with their text; the printed answers are left out, because the page shows the real ones).

| File | What it is |
| --- | --- |
| `src/notebook/kernel-core.ts` | `createKernel`: the engine host's operations (`statement.split`, `session.open`, `session.run`, `session.restart`, `session.close`) answered over a `Session`. It opens only `:memory:` |
| `src/notebook/kernel-worker.ts`, `kernel-client.ts` | That kernel in a worker on WASM SQLite, and the client that calls it, with a timeout that ends a run that does not finish |
| `src/notebook/cell-editor.ts` | One Monaco editor per cell, a document of the notebook under a `vscode-notebook-cell:` URI, so the language server knows the cells above |
| `src/notebook/notebook-page.ts`, `notebook.ts` | The page: cells, Run all, Stop, Restart, and the outputs, which are drawn with `textContent` |
| `src/notebook.html`, `src/nb.css`, `src/try.html` | The markup, the styles, and the standalone page |

A cell is run by the shared `@typedblite/notebook` runner, so it behaves as in VS Code. Tests: `test/kernel-*.test.ts`,
`try-it-journey.test.ts` (the document played on the kernel) and `try-it-structure.test.ts`, and `test-browser/notebook.test.ts`
plays it through the page in Chromium.

## Tests

```bash
npm exec nx -- run playground:test           # unit tests, with the coverage floor
npm exec nx -- run playground:test-browser   # the page and worker in a real Chromium
```

The browser test needs Playwright's Chromium (`npx playwright-core install chromium`). It checks that the engine
runs in a worker, that nothing is requested from another origin, that a program's text is shown as text and never
becomes an element (and that breaking this fails the test), that a shared link reproduces a program, and that the
page fits a phone. It also drives the editor: the language server is spoken to over LSP (the page's messages to its
worker are recorded and checked), names are colored by what the server resolved them to, errors are underlined and
clear when fixed, and completion, hover and formatting work. Each of those fails if the language client is switched
off. `test/language-server.test.ts` runs the server alone over the real protocol in Node.

## Not done

- **Hosting.** `.build/` is static files and can be served from any path. The website (`apps/website`) hosts the playground at `/playground/`, in its own layout.
  Build it with `node build.mjs --minify`: a first visit is about 2.1 MB gzipped (Monaco is 1.1 MB of it, the
  run worker 0.3 MB, the SQLite engine 0.4 MB, the language server 0.2 MB).
- **A real-browser test of Stop.** The timeout and stop logic is tested with a fake worker, because a query that
  reliably runs long is not a thing a test can make.
