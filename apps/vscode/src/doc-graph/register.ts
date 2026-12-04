import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import * as vscode from 'vscode';

import { INGEST_COMMAND } from '../data-store/constants.js';
import type { DataStoreTools } from '../data-store/register.js';
import { HostRequestError, HostUnavailableError } from '../host/host-client.js';
import { CHOOSE_COMMAND, CHOOSE_GRAPH_COMMAND, DEFAULT_NODE_LIMIT, FILTER_COMMAND, NODE_LIMIT_SETTING, OPEN_COMMAND, OPEN_FILE_COMMAND, SEARCH_COMMAND, SELECT_COMMAND, STATE_COMMAND } from './constants.js';
import { detailOf, type Detail } from './detail.js';
import { readSelection, type FilterSelection } from './facets.js';
import { focusOf, type Focus } from './focus.js';
import { graphModel, type GraphModel } from './model.js';
import { docGraphPanelHtml } from './panel-html.js';
import { projectFile } from './project-file.js';
import { isFromDocGraphPanel, type Drawn, type Focused, type ToDocGraphPanel } from './protocol.js';
import { MAX_SEARCH_TEXT, searchDocuments, type SearchResult } from './search.js';
import { describeRead, firstProjectRoot, readOnly, readStore, type StoreRead } from './store.js';
import { newNonce } from '../explorer/panel-html.js';

const run = promisify(execFile);

/** What `typedblite.docGraph.state` answers. */
export interface DocGraphSnapshot {
  readonly root?: string;
  readonly project?: string;
  readonly read?: StoreRead;
  readonly status: { readonly visible: boolean; readonly text: string; readonly tooltip: string };
  /** The panel: whether it is open, what it was last sent, and what it said it drew. */
  readonly panel: {
    readonly open: boolean;
    readonly model?: GraphModel;
    readonly drawn?: Drawn;
    readonly selection: FilterSelection;
    readonly search?: { readonly text: string; readonly total: number; readonly refused?: string };
    readonly focus?: Focus;
    readonly focused?: Focused;
    readonly detail?: Detail | null;
    /** The last file opened from a node: the document, and the path inside the project that was opened. */
    readonly opened?: { readonly id: string; readonly path: string };
  };
}

/** A store to open without a dialog: for a script, a test, or another extension. */
export interface OpenRequest {
  readonly root?: string;
}

/**
 * The doc-graph explorer's *Open a store*: the first workspace folder that is a project, or a directory the user chooses, read through
 * the data store's sidecar into a bounded model, with the offer to ingest when it holds no documents. Phase 01 draws nothing; the
 * status bar says what was read, and `typedblite.docGraph.state` is how the e2e asserts it. The decisions are in `store.ts`, tested
 * there; this is only the calls into VS Code, so `e2e/suite.ts` is what runs it (see `vitest.config.ts`).
 *
 * 🔴 It reads, and never writes: the only way it can change a store is the ingest, which it offers and the user runs.
 */
export function registerDocGraph(context: vscode.ExtensionContext, tools: DataStoreTools): void {
  const { client } = tools;
  let current: { root: string; project: string; read: StoreRead } | undefined;
  let panel: vscode.WebviewPanel | undefined;
  let model: GraphModel | undefined;
  let drawn: Drawn | undefined;
  let selection: FilterSelection = {};
  let search: SearchResult | undefined;
  let selected: string | null = null;
  let focus: Focus | undefined;
  let focused: Focused | undefined;
  let detail: Detail | null | undefined;
  let opened: { id: string; path: string } | undefined;

  const send = (message: ToDocGraphPanel) => void panel?.webview.postMessage(message);
  const post = () => {
    if (model !== undefined) send({ type: 'graph', model });
  };
  const reader = () => {
    if (current === undefined) throw new Error('No store is open.');
    const { root } = current;
    return readOnly((operation, input) => client.call(root, operation, input));
  };
  const nodeLimit = () => vscode.workspace.getConfiguration().get<number>(NODE_LIMIT_SETTING) ?? DEFAULT_NODE_LIMIT;

  /** What the panel shows follows from the filter, the search and the selection, and the extension decides it (`focusOf`). */
  const refocus = () => {
    if (model === undefined) return;
    focus = focusOf(model, { selection, ...(search === undefined ? {} : { search }), selected });
    // A selection the filter now hides is closed, so the detail never shows what the graph does not.
    if (selected !== null && focus.selected === null) {
      selected = null;
      detail = null;
      send({ type: 'detail', detail: null });
    }
    send({ type: 'focus', focus });
  };
  const onFilter = (next: FilterSelection) => {
    selection = next;
    refocus();
  };
  const onSearch = async (text: string): Promise<void> => {
    search = text.trim() === '' || current === undefined ? undefined : await searchDocuments(reader(), text, nodeLimit());
    refocus();
  };
  const onSelect = (id: string | null) => {
    selected = id;
    detail = model === undefined || id === null ? null : (detailOf(model, id) ?? null);
    send({ type: 'detail', detail });
    refocus();
  };
  /** Open the file behind a document. 🔴 Its `path` is the store's data and is not trusted: `projectFile` refuses what leaves the project. */
  const onOpenFile = async (id: string): Promise<void> => {
    if (current === undefined || model === undefined || !model.nodes.some((node) => node.id === id)) return;
    const document = await reader()<{ path?: string } | undefined>('document.get', { 'document-id': id });
    if (document?.path === undefined) return void vscode.window.showWarningMessage(`The store no longer holds ${id}: ingest the documentation again.`);
    const file = projectFile(current.root, document.path);
    if (file === undefined) return void vscode.window.showWarningMessage(`Not opened: the path ${JSON.stringify(document.path)} is not inside the project.`);
    try {
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(file)), { viewColumn: vscode.ViewColumn.One, preview: false });
      opened = { id, path: document.path };
    } catch {
      void vscode.window.showWarningMessage(`The file ${document.path} is gone. Ingest the documentation again.`);
    }
  };
  /** Draw what was read: the panel opens the first time and is reused after, and a read is what redraws it. */
  const showGraph = (project: string, read: StoreRead): void => {
    model = graphModel(project, read);
    drawn = undefined;
    // A new read is a new graph: what was filtered, searched and selected in the old one means nothing in it.
    selection = {};
    search = undefined;
    selected = null;
    focus = undefined;
    focused = undefined;
    detail = undefined;
    if (panel !== undefined) {
      panel.reveal(undefined, true);
      return post();
    }
    panel = vscode.window.createWebviewPanel('typedblite.docGraph', 'Doc-Graph', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'out', 'doc-graph')] });
    const script = panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'out', 'doc-graph', 'doc-graph.js'));
    panel.webview.html = docGraphPanelHtml({ nonce: newNonce(), cspSource: panel.webview.cspSource, scriptUri: script.toString() });
    // A webview is outside the extension's trust: only the messages the protocol names are read.
    panel.webview.onDidReceiveMessage((message: unknown) => {
      if (!isFromDocGraphPanel(message)) return;
      if (message.type === 'drawn') drawn = message.drawn;
      else if (message.type === 'focused') focused = message.focused;
      else if (message.type === 'filter') onFilter(readSelection(message.selection) ?? {});
      else if (message.type === 'search') void onSearch(message.text);
      else if (message.type === 'select') onSelect(message.id);
      else if (message.type === 'open') void onOpenFile(message.id);
      else if (message.type === 'choose') void readGraph(message.graphId);
      else post();
    });
    panel.onDidDispose(() => {
      panel = undefined;
      drawn = undefined;
    });
  };

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 49);
  status.command = OPEN_COMMAND;
  const paint = () => {
    if (current === undefined) return status.hide();
    const { text, tooltip } = describeRead(current.project, current.read);
    status.text = text;
    status.tooltip = `${tooltip} Click to read the store again.`;
    status.show();
  };

  /**
   * Ask the data store whether a directory is in a project, so a custom marker directory is honoured: its exit code says it. `status`
   * walks up, so a folder inside a project is in it, and the project's root is the one it reports, not the folder asked about.
   */
  const projectOf = async (directory: string): Promise<{ project: string; root: string } | undefined> => {
    try {
      const { stdout } = await run(tools.configuredNode() || 'node', [tools.binaryPath(), 'status', directory]);
      const found = JSON.parse(stdout.trim().split('\n').pop() ?? '{}') as { project?: string; root?: string };
      return { project: found.project ?? directory, root: found.root ?? directory };
    } catch {
      return undefined;
    }
  };

  const offerProject = async (root: string): Promise<void> => {
    const choice = await vscode.window.showInformationMessage(`${root} is not a TypeDBLite project yet: it has no project marker.`, 'Create project', 'Choose another directory');
    if (choice === 'Choose another directory') return void (await vscode.commands.executeCommand(CHOOSE_COMMAND));
    if (choice !== 'Create project') return;
    try {
      await run(tools.configuredNode() || 'node', [tools.binaryPath(), 'init', root]);
      await open({ root });
    } catch (error) {
      void vscode.window.showErrorMessage(`Could not create the project: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const offerIngest = async (root: string): Promise<void> => {
    const inWorkspace = (vscode.workspace.workspaceFolders ?? []).some((folder) => folder.uri.fsPath === root);
    if (!inWorkspace) return void vscode.window.showInformationMessage('This store has no documents. Run documentation.ingest with the data store to fill it.');
    const choice = await vscode.window.showInformationMessage('This store has no documents.', 'Ingest documentation');
    if (choice === 'Ingest documentation') await vscode.commands.executeCommand(INGEST_COMMAND);
  };

  /** Read another graph of the store that is open, and draw it. A graph that is not in the store is read as the default is. */
  async function readGraph(graphId: string): Promise<DocGraphSnapshot> {
    if (current === undefined) return snapshot();
    const { root, project } = current;
    try {
      const read = await readStore(readOnly((operation, input) => client.call(root, operation, input)), { nodeLimit: nodeLimit(), graphId });
      current = { root, project, read };
      paint();
      showGraph(project, read);
    } catch (error) {
      if (!(error instanceof HostRequestError || error instanceof HostUnavailableError)) throw error;
      void vscode.window.showErrorMessage(error.message);
    }
    return snapshot();
  }

  async function open(request?: OpenRequest): Promise<DocGraphSnapshot> {
    const folders = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
    const directory = request?.root ?? (await firstProjectRoot(folders, async (candidate) => (await projectOf(candidate)) !== undefined));
    if (directory === undefined) {
      void vscode.window.showInformationMessage(
        folders.length === 0 ? 'Open a folder first, or choose a project directory.' : 'No open folder is a TypeDBLite project.',
        ...(folders.length === 0 ? ['Choose a directory'] : ['Create project', 'Choose a directory']),
      ).then(async (choice) => {
        if (choice === 'Choose a directory') await vscode.commands.executeCommand(CHOOSE_COMMAND);
        else if (choice === 'Create project' && folders[0] !== undefined) await offerProject(folders[0]);
      });
      return snapshot();
    }
    const found = await projectOf(directory);
    if (found === undefined) {
      void offerProject(directory);
      return snapshot();
    }
    const { project, root } = found;
    try {
      const nodeLimit = vscode.workspace.getConfiguration().get<number>(NODE_LIMIT_SETTING) ?? DEFAULT_NODE_LIMIT;
      const read = await readStore(readOnly((operation, input) => client.call(root, operation, input)), { nodeLimit });
      current = { root, project, read };
      paint();
      showGraph(project, read);
      if (read.state !== 'read') void offerIngest(root);
    } catch (error) {
      if (!(error instanceof HostRequestError || error instanceof HostUnavailableError)) throw error;
      void vscode.window.showErrorMessage(error.message);
    }
    return snapshot();
  }

  const snapshot = (): DocGraphSnapshot => ({
    ...(current === undefined ? {} : { root: current.root, project: current.project, read: current.read }),
    status: { visible: current !== undefined, text: status.text ?? '', tooltip: typeof status.tooltip === 'string' ? status.tooltip : '' },
    panel: {
      open: panel !== undefined,
      ...(model === undefined ? {} : { model }),
      ...(drawn === undefined ? {} : { drawn }),
      selection,
      ...(search === undefined ? {} : { search: { text: search.text, total: search.total, ...(search.refused === undefined ? {} : { refused: search.refused }) } }),
      ...(focus === undefined ? {} : { focus }),
      ...(focused === undefined ? {} : { focused }),
      ...(detail === undefined ? {} : { detail }),
      ...(opened === undefined ? {} : { opened }),
    },
  });

  context.subscriptions.push(
    status,
    { dispose: () => panel?.dispose() },
    vscode.commands.registerCommand(OPEN_COMMAND, (request?: OpenRequest) => open(request)),
    vscode.commands.registerCommand(CHOOSE_COMMAND, async () => {
      const [picked] = (await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: 'Open this project', title: 'Open the store of…' })) ?? [];
      return picked === undefined ? snapshot() : open({ root: picked.fsPath });
    }),
    vscode.commands.registerCommand(STATE_COMMAND, snapshot),
    vscode.commands.registerCommand(CHOOSE_GRAPH_COMMAND, (graphId: unknown) => (typeof graphId === 'string' ? readGraph(graphId.slice(0, 200)) : snapshot())),
    // What the panel's messages do, as commands, so the e2e can drive them without a webview to click. Hidden from the palette.
    vscode.commands.registerCommand(FILTER_COMMAND, (value: unknown) => {
      onFilter(readSelection(value) ?? {});
      return snapshot();
    }),
    vscode.commands.registerCommand(SEARCH_COMMAND, async (text: unknown) => {
      await onSearch(typeof text === 'string' ? text.slice(0, MAX_SEARCH_TEXT) : '');
      return snapshot();
    }),
    vscode.commands.registerCommand(SELECT_COMMAND, (id: unknown) => {
      onSelect(typeof id === 'string' ? id : null);
      return snapshot();
    }),
    vscode.commands.registerCommand(OPEN_FILE_COMMAND, async (id: unknown) => {
      if (typeof id === 'string') await onOpenFile(id);
      return snapshot();
    }),
  );
}
