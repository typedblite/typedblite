import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

import { testDefaults } from '../../vitest.shared';

const defaults = testDefaults('typeqlite-vscode');

export default defineConfig({
  test: {
    ...defaults,
    include: ['test/**/*.test.ts'],
    coverage: {
      ...defaults.coverage,
      // 🔴 Out of the unit floor by name: code that runs only inside a host this runner does not provide, each with where it
      // IS run. Nothing else may be excluded to pass the floor (the launch plan's decision 9). What the notebook decides
      // lives in modules that stay in and are tested here (the format, the runner, the sessions, the outputs, the export).
      exclude: [
        ...defaults.coverage.exclude,
        // VS Code's notebook controller, status bar and commands: they call `vscode.notebooks` and `vscode.window`, which exist
        // only in the extension host. `e2e/suite.ts` runs them in a real VS Code against the installed `.vsix` (Run All, a
        // refusal on its cell, restart, choosing a store, Commit, the exports).
        'src/notebook/controller.ts',
        'src/notebook/store-commands.ts',
        // The language server's notebook capability: it runs in the bundled server, a separate process this runner's coverage
        // cannot see. `test/notebook-server.test.ts` drives that bundle over stdio.
        'src/language-server/notebook-sync.ts',
        // The debugger's registration: the inline adapter factory and the configuration provider call `vscode.debug` and
        // `vscode.workspace.fs`. The adapter itself is `@typedblite/debugger`, tested there and through the real host in
        // `test/debug-adapter.test.ts`; `e2e/suite.ts` runs a session through `vscode.debug.startDebugging`.
        'src/debug/register.ts',
        // *Ingest documentation*'s registration: the output channel, the notifications, the folder picker and the Explorer's
        // clicked item are `vscode.window` and `vscode.workspace` calls. What it decides is `src/data-store/ingest.ts`, tested
        // here, and the client is `data-store-client.ts`, tested here. `e2e/suite.ts` runs the command in a real VS Code (Phase 05).
        'src/data-store/register.ts',
        // The doc-graph explorer's registration: the status bar item, the notifications, the folder picker and the commands are
        // `vscode.window` and `vscode.commands` calls. What it decides is `src/doc-graph/store.ts`, tested here. `e2e/suite.ts` runs
        // the commands in a real VS Code against the bundled data store.
        'src/doc-graph/register.ts',
        // The graph explorer's registration: the results panel, the status bar item, the CodeLens provider, the quick picks and the
        // commands are `vscode.window`, `vscode.languages` and `vscode.commands` calls. What they decide is `@typedblite/explorer`
        // (`ExplorerSession`, `resultsOf`, `renderResults`, `statementAt`), tested in libs/explorer including against the real host,
        // and the panel's page is `panel-html.ts`, tested here. `e2e/suite.ts` runs the commands in a real VS Code.
        'src/explorer/register.ts',
        // The script that runs inside the panel's webview: a browser, not this runner. It paints `renderResults` (tested) and posts
        // the tab chosen; the message it posts is `isFromPanel`'s (tested).
        'src/explorer/webview/panel.ts',
        // The schema half: the tree view, the graph panel and the commands are `vscode.window` calls; what they show is `schemaTree`
        // and `schemaGraph` (libs/explorer, tested against a real host's snapshot), and the page is `schemaPanelHtml`, tested here.
        // `e2e/suite.ts` runs the commands and reads what the view and the panel were given.
        'src/explorer/schema-view.ts',
        // Cytoscape's script inside the schema panel's webview: a browser. It draws the graph it is sent (asserted through the state).
        'src/explorer/webview/schema-graph.ts',
        // Cytoscape's script inside the Doc-Graph panel's webview: a browser. It draws the model it is sent (`graphModel`, tested here) and
        // reports what it drew, which `e2e/suite.ts` asserts through `typedblite.docGraph.state`.
        'src/doc-graph/webview/doc-graph.ts',
        // Cytoscape's drawing of an answer inside the results panel's webview: a browser. It draws the graph it is sent and applies a
        // focus the extension computed; `answerGraph`, `neighbourhood` and `searchGraph` are tested in libs/explorer.
        'src/explorer/webview/answer-draw.ts',
      ],
    },
  },
  resolve: {
    // 🔴 `vscode` exists only inside VS Code's extension host. Modules that import it are unit-tested
    // against a fake of the parts they call; the real thing is the e2e suite's job (ADR-008 D7).
    alias: { vscode: fileURLToPath(new URL('./test/fakes/vscode.ts', import.meta.url)) },
  },
});
