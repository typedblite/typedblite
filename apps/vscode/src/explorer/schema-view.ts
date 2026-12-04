import * as vscode from 'vscode';

import {
  isFromSchemaPanel,
  schemaGraph,
  schemaTree,
  type ExplorerSession,
  type SchemaGraph,
  type SchemaTreeItem,
  type SchemaTreeKind,
  type ToSchemaPanel,
} from '@typedblite/explorer';

import { SCHEMA_GRAPH_COMMAND, SCHEMA_PANEL_TYPE, SCHEMA_REFRESH_COMMAND, SCHEMA_VIEW, STORE_OPEN_CONTEXT } from './constants.js';
import { newNonce, schemaPanelHtml } from './panel-html.js';

/** What `typedblite.explorer.state` answers about the schema: what the view and the graph panel were last given. */
export interface SchemaSnapshotState {
  readonly tree: readonly SchemaTreeItem[];
  readonly graph: SchemaGraph;
  readonly stale: boolean;
  readonly graphPanelOpen: boolean;
  /** How many times the schema was read from the host: it changes only when the user opens a store or refreshes (ADR-017 D3). */
  readonly loads: number;
}

const ICONS: Record<SchemaTreeKind, string> = {
  group: 'folder',
  entity: 'symbol-class',
  relation: 'symbol-interface',
  attribute: 'symbol-field',
  role: 'symbol-event',
  owns: 'symbol-field',
  plays: 'arrow-right',
};

const EMPTY: SchemaGraph = { nodes: [], edges: [] };

/**
 * The graph explorer's schema half (feature graph-explorer, Phase 03): a tree view of the open store's types in the Explorer
 * sidebar, and a panel that draws their declared edges. Both are made from the host's `schema.get` (`session.schema()`).
 *
 * 🔴 **Reloaded only when asked** (ADR-017 D3): when a store is opened, and by the Refresh button. A `define` marks the view out of
 * date and says so; it does not reload it. The decisions are in `@typedblite/explorer` (`schemaTree`, `schemaGraph`), tested without
 * VS Code; this is only the calls into VS Code, so `e2e/suite.ts` is what runs it (see `vitest.config.ts`).
 */
export function registerSchemaView(context: vscode.ExtensionContext, session: ExplorerSession): () => SchemaSnapshotState {
  let tree: readonly SchemaTreeItem[] = [];
  let graph: SchemaGraph = EMPTY;
  let loads = 0;
  const changed = new vscode.EventEmitter<void>();

  const provider: vscode.TreeDataProvider<SchemaTreeItem> = {
    onDidChangeTreeData: changed.event,
    getChildren: (item) => (item === undefined ? [...tree] : [...item.children]),
    getTreeItem(item) {
      const node = new vscode.TreeItem(item.label, item.children.length === 0 ? vscode.TreeItemCollapsibleState.None : item.kind === 'group' ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
      node.id = item.id;
      node.description = item.description;
      node.iconPath = new vscode.ThemeIcon(ICONS[item.kind]);
      // A type can be browsed; its members and the groups cannot.
      if (item.kind === 'entity' || item.kind === 'relation' || item.kind === 'attribute') node.contextValue = 'type';
      return node;
    },
  };
  const view = vscode.window.createTreeView(SCHEMA_VIEW, { treeDataProvider: provider, showCollapseAll: true });

  // --- The graph panel -----------------------------------------------------------------------------------------------------------
  let panel: vscode.WebviewPanel | undefined;
  const post = () => void panel?.webview.postMessage({ type: 'schema', graph, stale: session.state.schemaStale } satisfies ToSchemaPanel);

  function showGraph(): void {
    if (panel !== undefined) {
      panel.reveal(undefined, true);
      return post();
    }
    panel = vscode.window.createWebviewPanel(SCHEMA_PANEL_TYPE, 'TypeDBLite schema', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'out', 'explorer')] });
    const script = panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'out', 'explorer', 'schema-graph.js'));
    panel.webview.html = schemaPanelHtml({ nonce: newNonce(), cspSource: panel.webview.cspSource, scriptUri: script.toString() });
    // A webview is outside the extension's trust: only the message the protocol names is read.
    panel.webview.onDidReceiveMessage((message: unknown) => isFromSchemaPanel(message) && post());
    panel.onDidDispose(() => {
      panel = undefined;
    });
  }

  // --- Loading, only when asked --------------------------------------------------------------------------------------------------
  async function reload(): Promise<void> {
    if (!session.state.open) return void vscode.window.showInformationMessage('No store is open. Open one first.');
    try {
      const snapshot = await session.schema();
      loads += 1;
      tree = schemaTree(snapshot);
      graph = schemaGraph(snapshot);
    } catch (error) {
      return void vscode.window.showErrorMessage(`Could not read the schema: ${error instanceof Error ? error.message : String(error)}`);
    }
    changed.fire();
    paint();
  }

  function paint(): void {
    view.description = session.state.schemaStale ? 'out of date: refresh' : undefined;
    post();
  }

  let was: string | undefined;
  const onState = (state: typeof session.state) => {
    const now = state.open ? `${state.location}` : undefined;
    void vscode.commands.executeCommand('setContext', STORE_OPEN_CONTEXT, state.open);
    if (now !== was) {
      was = now;
      if (now === undefined) {
        tree = [];
        graph = EMPTY;
        changed.fire();
        return paint();
      }
      // A store was just opened: reading its schema is what the user asked for by opening it.
      return void reload();
    }
    paint();
  };

  context.subscriptions.push(
    view,
    changed,
    { dispose: session.onDidChange(onState) },
    { dispose: () => panel?.dispose() },
    vscode.commands.registerCommand(SCHEMA_REFRESH_COMMAND, reload),
    vscode.commands.registerCommand(SCHEMA_GRAPH_COMMAND, async () => {
      if (!session.state.open) return void vscode.window.showInformationMessage('No store is open. Open one first.');
      if (tree.length === 0 && graph.nodes.length === 0) await reload();
      showGraph();
    }),
  );
  void vscode.commands.executeCommand('setContext', STORE_OPEN_CONTEXT, session.state.open);

  return () => ({ tree, graph, stale: session.state.schemaStale, graphPanelOpen: panel !== undefined, loads });
}
