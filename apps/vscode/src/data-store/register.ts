import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

import * as vscode from 'vscode';

import { HOST_NODE_SETTING } from '../host/constants.js';
import { DATA_STORE_PATH_SETTING, INGEST_COMMAND } from './constants.js';
import { DataStoreClient } from './data-store-client.js';
import { projectRelative, runIngest, type IngestReportView, type IngestUi } from './ingest.js';

const run = promisify(execFile);

/**
 * *Ingest documentation* on the palette and on the Explorer's context menu, over the data store's sidecar. The decisions are in
 * `ingest.ts`; this is only the calls into VS Code, so `e2e/suite.ts` is what runs it (see `vitest.config.ts`).
 */
/** What *Ingest documentation* and the doc-graph explorer share: the client, and how to run the binary the client runs. */
export interface DataStoreTools {
  readonly client: DataStoreClient;
  readonly binaryPath: () => string;
  readonly configuredNode: () => string | undefined;
}

export function registerDataStore(context: vscode.ExtensionContext): DataStoreTools {
  const configuration = () => vscode.workspace.getConfiguration();
  const binaryPath = () => configuration().get<string>(DATA_STORE_PATH_SETTING)?.trim() || context.asAbsolutePath(join('out', 'data-store', 'main.mjs'));
  const configuredNode = () => configuration().get<string>(HOST_NODE_SETTING) || undefined;
  const client = new DataStoreClient({ binaryPath, configuredNode });
  const output = vscode.window.createOutputChannel('TypeDBLite documentation');

  const ui: IngestUi = {
    async pickFolder(root) {
      const [picked] =
        (await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, defaultUri: vscode.Uri.file(root), openLabel: 'Ingest this folder', title: 'Ingest documentation from…' })) ?? [];
      return picked === undefined ? undefined : projectRelative(root, picked.fsPath);
    },
    showReport(lines, summary, hasProblems) {
      output.clear();
      output.appendLine(lines.join('\n'));
      void (hasProblems ? vscode.window.showWarningMessage(summary, 'Show report') : vscode.window.showInformationMessage(summary, 'Show report')).then((choice) => {
        if (choice === 'Show report') output.show(true);
      });
    },
    showError(message, action) {
      const actions = action === 'init' ? ['Create project'] : [];
      void vscode.window.showErrorMessage(message, ...actions).then(async (choice) => {
        if (choice !== 'Create project') return;
        const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        if (root === undefined) return;
        try {
          await run(configuredNode() || 'node', [binaryPath(), 'init', root]);
          void vscode.window.showInformationMessage(`Created ${join(root, '.data', 'project.json')}. Run Ingest documentation again.`);
        } catch (error) {
          void vscode.window.showErrorMessage(`Could not create the project: ${error instanceof Error ? error.message : String(error)}`);
        }
      });
    },
  };

  const exists = async (path: string) => {
    try {
      await vscode.workspace.fs.stat(vscode.Uri.file(path));
      return true;
    } catch {
      return false;
    }
  };

  context.subscriptions.push(
    client,
    output,
    vscode.commands.registerCommand(INGEST_COMMAND, async (clicked?: vscode.Uri) => {
      const roots = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
      await runIngest({
        roots,
        exists,
        target: clicked?.fsPath,
        rootFor: (path) => vscode.workspace.getWorkspaceFolder(vscode.Uri.file(path))?.uri.fsPath,
        ui,
        ingest: (root, path) => client.call<IngestReportView>(root, 'documentation.ingest', { path }),
      });
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(HOST_NODE_SETTING) || event.affectsConfiguration(DATA_STORE_PATH_SETTING)) void client.stop();
    }),
  );
  return { client, binaryPath, configuredNode };
}
