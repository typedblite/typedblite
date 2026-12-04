import * as vscode from 'vscode';

import {
  ExplorerSession,
  browseStatement,
  DEFAULT_ROW_LIMIT,
  exportFilename,
  graphToJson,
  History,
  isFromPanel,
  neighbourhood,
  NoStoreError,
  pngPayload,
  SavedQueries,
  searchGraph,
  tableToCsv,
  tableToJson,
  statementAt,
  type ExplorerState,
  type ExportFormat,
  type HistoryEntry,
  type SavedQuery,
  type SaveOutcome,
  type GraphFocus,
  type ExpansionScope,
  type ExpansionWhat,
  type LocatedStatement,
  type ResultsModel,
  type ResultsView,
  type StoreChoice,
  type ThingDetail,
  type ToPanel,
} from '@typedblite/explorer';

import type { HostClient } from '../host/host-client.js';
import {
  BEGIN_COMMAND,
  BROWSE_COMMAND,
  DETAIL_COMMAND,
  EXPAND_COMMAND,
  CLOSE_STORE_COMMAND,
  COMMIT_COMMAND,
  DELETE_SAVED_COMMAND,
  EXPORT_COMMAND,
  HISTORY_COMMAND,
  RUN_SAVED_COMMAND,
  SAVE_QUERY_COMMAND,
  MENU_COMMAND,
  OPEN_STORE_COMMAND,
  PANEL_TYPE,
  GRAPH_SEARCH_COMMAND,
  GRAPH_SELECT_COMMAND,
  NODE_LIMIT_SETTING,
  ROLLBACK_COMMAND,
  ROW_LIMIT_SETTING,
  RUN_COMMAND,
  STATE_COMMAND,
} from './constants.js';
import { newNonce, panelHtml } from './panel-html.js';
import { registerSchemaView, type SchemaSnapshotState } from './schema-view.js';

/** What `typedblite.explorer.state` answers: the store's state, and what the results panel was last sent and is showing. */
export interface ExplorerSnapshot {
  readonly state: ExplorerState;
  readonly model: ResultsModel | undefined;
  readonly view: ResultsView;
  /** What the Graph view highlights now: a clicked node's neighbourhood, or a search's matches. */
  readonly focus: GraphFocus | null;
  /** The detail open beside the graph, if any. */
  readonly detail: ThingDetail | null;
  readonly panelOpen: boolean;
  /** The statements run this session, newest first, and the queries saved for this workspace. */
  readonly history: readonly HistoryEntry[];
  readonly saved: readonly SavedQuery[];
  readonly schema: SchemaSnapshotState;
}

/** A store to open, given without a dialog: for a script, a test, or another extension. */
export type OpenRequest = { kind: 'memory'; schemas?: boolean } | { kind: 'file'; location: string };

const STORE_FILTERS = { 'TypeDBLite stores': ['db', 'sqlite', 'sqlite3'], 'All files': ['*'] };
const LANGUAGE = 'typeqlite';

/**
 * The graph explorer's run-and-results half (feature graph-explorer, Phase 02): open a store, run the statement under the cursor
 * from a `.tql` file, and read its answer as Log, Table and Raw in a panel, with the transaction in the status bar.
 *
 * The decisions are in `@typedblite/explorer` (`ExplorerSession`, `resultsOf`, `statementAt`), which is tested without VS Code; this
 * is only the calls into it, so `e2e/suite.ts` is what runs it (see `vitest.config.ts`).
 *
 * 🔴 **Nothing is written unless the user chose to write** (invariant 3): a store is opened only by the user's choice, a
 * transaction only by Begin, and the status bar always says which mode is on. The host runs every statement; the extension never
 * imports it (invariant 5).
 */
export function registerExplorer(context: vscode.ExtensionContext, host: HostClient): ExplorerSession {
  const session = new ExplorerSession(host, {
    get rowLimit() {
      return vscode.workspace.getConfiguration().get<number>(ROW_LIMIT_SETTING) ?? undefined;
    },
    get nodeLimit() {
      return vscode.workspace.getConfiguration().get<number>(NODE_LIMIT_SETTING) ?? undefined;
    },
  });

  const history = new History();
  const saved = new SavedQueries(context.workspaceState);

  // --- The results panel ---------------------------------------------------------------------------------------------------------
  let panel: vscode.WebviewPanel | undefined;
  let model: ResultsModel | undefined;
  let view: ResultsView = 'log';
  let focus: GraphFocus | null = null;
  let detail: ThingDetail | null = null;
  /** Expansions and details change the model one after another, never interleaved. */
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };
  const post = (message: ToPanel) => void panel?.webview.postMessage(message);

  /** The Graph view's highlight is decided here, from the pure functions, and the panel only applies it. */
  function setFocus(next: GraphFocus | null): void {
    focus = next;
    post({ type: 'focus', focus });
  }
  function select(id: string | null): void {
    const graph = model?.graph;
    setFocus(id === null || graph === undefined ? null : neighbourhood(graph, id));
  }
  function search(text: string): void {
    const graph = model?.graph;
    setFocus(text.trim() === '' || graph === undefined ? null : searchGraph(graph, text));
  }

  function showResults(next: ResultsModel): void {
    model = next;
    focus = null;
    detail = null;
    if (panel === undefined) {
      panel = vscode.window.createWebviewPanel(PANEL_TYPE, 'TypeDBLite results', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'out', 'explorer')],
      });
      const script = panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'out', 'explorer', 'panel.js'));
      panel.webview.html = panelHtml({ nonce: newNonce(), cspSource: panel.webview.cspSource, scriptUri: script.toString() });
      panel.webview.onDidReceiveMessage((message: unknown) => {
        // A webview is outside the extension's trust: only the messages the protocol names are read.
        if (!isFromPanel(message)) return;
        if (message.type === 'view') view = message.view;
        else if (message.type === 'select') select(message.id);
        else if (message.type === 'search') search(message.text);
        else if (message.type === 'expand') void expand(message);
        else if (message.type === 'detail') void showDetail(message.id);
        else if (message.type === 'export') void exportResults();
        else if (message.type === 'png') pendingPng?.(message.dataUrl);
        else if (model !== undefined) post({ type: 'results', model });
      });
      panel.onDidDispose(() => {
        panel = undefined;
      });
    } else {
      panel.reveal(undefined, true);
    }
    post({ type: 'results', model: next });
    post({ type: 'view', view });
    post({ type: 'detail', detail: null });
  }

  // --- Exploring from a node -----------------------------------------------------------------------------------------------------
  /** 🔴 A read: `session.expand` runs a `match … select … limit` and joins its answer to the graph; the Log shows the statement. */
  function expand(request: { id: string; what: ExpansionWhat; scope: ExpansionScope }): Promise<void> {
    return enqueue(async () => {
      if (model === undefined) return void vscode.window.showInformationMessage('Run a statement first: there is no graph to expand.');
      try {
        model = await session.expand(model, request);
        post({ type: 'results', model });
      } catch (error) {
        if (error instanceof NoStoreError) return void vscode.window.showInformationMessage(error.message);
        void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
      }
    });
  }

  function showDetail(id: string): Promise<void> {
    return enqueue(async () => {
      if (model === undefined) return;
      try {
        const out = await session.detail(model, id);
        detail = out.detail ?? null;
        model = { ...model, log: [...out.log] };
        post({ type: 'results', model });
        post({ type: 'detail', detail });
      } catch (error) {
        if (error instanceof NoStoreError) return void vscode.window.showInformationMessage(error.message);
        void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
      }
    });
  }

  // --- The status bar ------------------------------------------------------------------------------------------------------------
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.command = MENU_COMMAND;
  const paintStatus = (state: ExplorerState) => {
    if (!state.open) return status.hide();
    const where = state.location === ':memory:' ? 'in memory' : (state.location ?? '');
    status.text = `$(database) ${where} · ${state.mode}${state.uncommitted ? '*' : ''}`;
    status.tooltip =
      state.mode === 'auto'
        ? 'TypeDBLite store: each statement is its own transaction, and a write is permanent. Click for Begin, Close.'
        : state.uncommitted
          ? 'TypeDBLite store: a transaction holds uncommitted changes. Click for Commit, Rollback.'
          : 'TypeDBLite store: a transaction is open. Click for Commit, Rollback.';
    status.show();
  };
  paintStatus(session.state);

  // --- Opening a store -----------------------------------------------------------------------------------------------------------
  async function workspaceSchemas(): Promise<{ name: string; text: string }[]> {
    const files = await vscode.workspace.findFiles('**/*.typeqlite', '**/node_modules/**');
    const decoder = new TextDecoder();
    const schemas = await Promise.all(files.map(async (uri) => ({ name: vscode.workspace.asRelativePath(uri), text: decoder.decode(await vscode.workspace.fs.readFile(uri)) })));
    return schemas.sort((a, b) => a.name.localeCompare(b.name));
  }

  async function chooseStore(): Promise<StoreChoice | undefined> {
    const pick = await vscode.window.showQuickPick(
      [
        { label: "In memory, with the workspace's schema", detail: 'Applies every .typeqlite file in the workspace to a store that is gone when it closes', id: 'schema' },
        { label: 'In memory, empty', detail: 'Define a schema from a .tql file', id: 'empty' },
        { label: 'A store file…', detail: 'Open a SQLite file. In auto mode a write is permanent', id: 'file' },
      ],
      { title: 'Open a store for the TypeDBLite explorer' },
    );
    if (pick === undefined) return undefined;
    if (pick.id === 'empty') return { kind: 'memory' };
    if (pick.id === 'schema') return { kind: 'memory', schemas: await workspaceSchemas() };
    const [file] = (await vscode.window.showOpenDialog({ canSelectMany: false, filters: STORE_FILTERS, openLabel: 'Open this store' })) ?? [];
    return file === undefined ? undefined : { kind: 'file', location: file.fsPath };
  }

  async function openStore(request?: OpenRequest): Promise<boolean> {
    const choice: StoreChoice | undefined =
      request === undefined ? await chooseStore() : request.kind === 'file' ? request : { kind: 'memory', ...(request.schemas === true ? { schemas: await workspaceSchemas() } : {}) };
    if (choice === undefined) return false;
    try {
      await session.open(choice);
      return true;
    } catch (error) {
      void vscode.window.showErrorMessage(`Could not open the store: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  // --- Running a statement -------------------------------------------------------------------------------------------------------
  async function statementFromEditor(editor: vscode.TextEditor): Promise<string | undefined> {
    const selected = editor.document.getText(editor.selection).trim();
    if (selected !== '') return selected;
    const { statements } = await host.call<{ statements: LocatedStatement[] }>('statement.locate', { source: editor.document.getText() });
    return statementAt(statements, editor.selection.active)?.text;
  }

  async function run(statement?: string): Promise<void> {
    let text = statement;
    if (text === undefined) {
      const editor = vscode.window.activeTextEditor;
      if (editor === undefined || editor.document.languageId !== LANGUAGE) return void vscode.window.showInformationMessage('Put the cursor in a TypeQLite statement in a .tql file.');
      text = await statementFromEditor(editor);
      if (text === undefined) return void vscode.window.showInformationMessage('There is no statement at the cursor.');
    }
    if (!session.state.open && !(await openStore())) return;
    try {
      const answered = await session.run(text);
      history.add({ statement: text, at: Date.now(), state: answered.state, ...(answered.table === undefined ? {} : { rows: answered.table.total }) });
      showResults(answered);
    } catch (error) {
      if (error instanceof NoStoreError) return void vscode.window.showInformationMessage(error.message);
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
    }
  }

  /** Browse the instances of a type: an ordinary run of `match $x isa <type>; select $x; limit N;`, so it is in the Log and can be copied. */
  async function browse(argument?: unknown): Promise<void> {
    let type: string | undefined;
    if (typeof argument === 'string') type = argument;
    else if (typeof argument === 'object' && argument !== null && typeof (argument as { label?: unknown }).label === 'string') {
      const item = argument as { label: string; kind?: string };
      if (item.kind === 'entity' || item.kind === 'relation' || item.kind === 'attribute') type = item.label;
    }
    if (type === undefined) {
      if (!session.state.open && !(await openStore())) return;
      const snapshot = await session.schema();
      const pick = await vscode.window.showQuickPick([...snapshot.types, ...snapshot.attributes].sort(), { title: 'Browse the instances of a type' });
      if (pick === undefined) return;
      type = pick;
    }
    const statement = browseStatement(type, vscode.workspace.getConfiguration().get<number>(ROW_LIMIT_SETTING) ?? DEFAULT_ROW_LIMIT);
    if (statement === undefined) return void vscode.window.showErrorMessage(`'${type}' is not a type name a statement can carry.`);
    await run(statement);
  }

  // --- History, saved queries --------------------------------------------------------------------------------------------------
  const brief = (statement: string): string => statement.replace(/\s+/g, ' ').slice(0, 120);

  /** Run again a statement from this session's history: the one given (an index, for a script) or one picked. */
  async function runFromHistory(argument?: unknown): Promise<void> {
    const entries = history.entries;
    if (entries.length === 0) return void vscode.window.showInformationMessage('Nothing has been run yet this session.');
    const index = typeof argument === 'number' && Number.isInteger(argument) ? argument : undefined;
    let entry = index === undefined ? undefined : entries[index];
    if (index === undefined) {
      const pick = await vscode.window.showQuickPick(
        entries.map((candidate) => ({ label: brief(candidate.statement), description: candidate.state === 'rows' ? `${candidate.rows ?? 0} row(s)` : candidate.state, entry: candidate })),
        { title: 'Run again from this session' },
      );
      entry = pick?.entry;
    }
    if (entry !== undefined) await run(entry.statement);
  }

  /** Save a statement under a name: the one at the cursor, or the last run, with the name asked for unless given. */
  async function saveQuery(argument?: { name?: unknown; statement?: unknown; replace?: unknown }): Promise<SaveOutcome | undefined> {
    const given = typeof argument === 'object' && argument !== null;
    let statement = given && typeof argument.statement === 'string' ? argument.statement : undefined;
    if (statement === undefined) {
      const editor = vscode.window.activeTextEditor;
      statement = editor?.document.languageId === LANGUAGE ? await statementFromEditor(editor) : undefined;
      statement ??= model?.statement;
    }
    if (statement === undefined) return void vscode.window.showInformationMessage('Put the cursor in a statement, or run one, to save it.');
    let name = given && typeof argument.name === 'string' ? argument.name : undefined;
    name ??= await vscode.window.showInputBox({ title: 'Save this statement as', prompt: brief(statement), validateInput: (text) => (text.trim() === '' ? 'A saved query needs a name.' : undefined) });
    if (name === undefined) return undefined;
    let outcome = await saved.save(name, statement, { replace: given && argument.replace === true });
    if (outcome === 'exists' && !given) {
      const answer = await vscode.window.showWarningMessage(`A saved query named "${name.trim()}" exists. Replace it?`, { modal: true }, 'Replace');
      if (answer === 'Replace') outcome = await saved.save(name, statement, { replace: true });
    }
    if (typeof outcome === 'object') void vscode.window.showErrorMessage(outcome.invalid);
    else if (outcome !== 'exists') void vscode.window.showInformationMessage(`Saved "${name.trim()}".`);
    return outcome;
  }

  async function chooseSaved(title: string, name: unknown): Promise<SavedQuery | undefined> {
    const all = saved.list();
    if (typeof name === 'string') return all.find((query) => query.name === name);
    if (all.length === 0) return void vscode.window.showInformationMessage('No query is saved for this workspace yet.');
    return (await vscode.window.showQuickPick(all.map((query) => ({ label: query.name, detail: brief(query.statement), query })), { title }))?.query;
  }

  async function runSaved(name?: unknown): Promise<void> {
    const query = await chooseSaved('Run a saved query', name);
    if (query !== undefined) await run(query.statement);
  }

  async function deleteSaved(name?: unknown): Promise<boolean> {
    const query = await chooseSaved('Delete a saved query', name);
    if (query === undefined) return false;
    if (typeof name !== 'string' && (await vscode.window.showWarningMessage(`Delete the saved query "${query.name}"?`, { modal: true }, 'Delete')) !== 'Delete') return false;
    return saved.remove(query.name);
  }

  // --- Export -------------------------------------------------------------------------------------------------------------------
  let pendingPng: ((dataUrl: string) => void) | undefined;
  /** Asks the panel for the Graph's picture, showing the Graph tab first (the picture is of what is drawn). `undefined` when it does not come. */
  function graphPicture(): Promise<string | undefined> {
    if (panel === undefined || model?.graph === undefined) return Promise.resolve(undefined);
    if (view !== 'graph') {
      view = 'graph';
      post({ type: 'view', view });
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingPng = undefined;
        resolve(undefined);
      }, 5000);
      pendingPng = (dataUrl) => {
        clearTimeout(timer);
        pendingPng = undefined;
        resolve(pngPayload(dataUrl));
      };
      post({ type: 'png.request' });
    });
  }

  /** Writes what the panel shows to a file the user chose (or, for a script, the path given). Nothing leaves the machine. */
  async function exportResults(argument?: { format?: unknown; path?: unknown }): Promise<string | undefined> {
    if (model === undefined) return void vscode.window.showInformationMessage('Run a statement first: there is nothing to export.');
    const available: { label: string; format: ExportFormat }[] = [
      ...(model.table === undefined ? [] : [{ label: 'Table as CSV', format: 'csv' as const }, { label: 'Table as JSON', format: 'json' as const }]),
      ...(model.graph === undefined ? [] : [{ label: 'Graph as JSON', format: 'graph' as const }, { label: 'Graph as a PNG picture', format: 'png' as const }]),
    ];
    if (available.length === 0) return void vscode.window.showInformationMessage('This answer holds no table or graph to export.');
    const asked = typeof argument?.format === 'string' ? available.find((option) => option.format === argument.format) : undefined;
    const chosen = asked ?? (typeof argument?.format === 'string' ? undefined : await vscode.window.showQuickPick(available, { title: 'Export what the panel shows' }));
    if (chosen === undefined) return void (typeof argument?.format === 'string' && vscode.window.showErrorMessage(`The answer cannot be exported as ${argument.format}.`));
    let bytes: Uint8Array;
    if (chosen.format === 'png') {
      const payload = await graphPicture();
      if (payload === undefined) return void vscode.window.showWarningMessage('The panel did not send the Graph\'s picture: keep it visible and try again.');
      bytes = Buffer.from(payload, 'base64');
    } else {
      const text = chosen.format === 'csv' ? tableToCsv(model.table!) : chosen.format === 'json' ? tableToJson(model.table!) : graphToJson(model.graph!);
      bytes = new TextEncoder().encode(text);
    }
    let target: vscode.Uri | undefined;
    if (typeof argument?.path === 'string') target = vscode.Uri.file(argument.path);
    else {
      const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
      const name = exportFilename(chosen.format, new Date());
      target = await vscode.window.showSaveDialog({ defaultUri: folder === undefined ? vscode.Uri.file(name) : vscode.Uri.joinPath(folder, name), saveLabel: 'Export' });
    }
    if (target === undefined) return undefined;
    await vscode.workspace.fs.writeFile(target, bytes);
    const left = chosen.format === 'csv' || chosen.format === 'json' ? model.table!.hidden : 0;
    void vscode.window.showInformationMessage(`Exported to ${target.fsPath}${left > 0 ? `. ${left} more row(s) were not in the Table, so are not in the file` : ''}.`);
    return target.fsPath;
  }

  async function control(action: 'begin' | 'commit' | 'rollback'): Promise<void> {
    if (!session.state.open) return void vscode.window.showInformationMessage('No store is open.');
    const outcome = await session[action]();
    if (!outcome.ok) void vscode.window.showWarningMessage(outcome.message);
  }

  async function menu(): Promise<void> {
    const { state } = session;
    const items =
      state.mode === 'manual'
        ? [{ label: '$(check) Commit', id: 'commit' as const }, { label: '$(discard) Rollback', id: 'rollback' as const }]
        : [{ label: '$(play) Begin a transaction', id: 'begin' as const }];
    const pick = await vscode.window.showQuickPick([...items, { label: '$(close) Close the store', id: 'close' as const }], { title: 'TypeDBLite store' });
    if (pick === undefined) return;
    if (pick.id === 'close') await session.close();
    else await control(pick.id);
  }

  // --- A Run lens on each statement ----------------------------------------------------------------------------------------------
  // VS Code asks again whenever the document changes, so the lenses follow the statements without an event of ours.
  const lenses: vscode.CodeLensProvider = {
    async provideCodeLenses(document) {
      try {
        const { statements } = await host.call<{ statements: LocatedStatement[] }>('statement.locate', { source: document.getText() });
        return statements.map((statement) => new vscode.CodeLens(new vscode.Range(statement.line, 0, statement.line, 0), { title: '$(play) Run', command: RUN_COMMAND, arguments: [statement.text] }));
      } catch {
        return []; // No host (no suitable node) means no lenses; the Run command says why when it is used.
      }
    },
  };

  const schemaState = registerSchemaView(context, session);

  context.subscriptions.push(
    status,
    { dispose: session.onDidChange(paintStatus) },
    { dispose: () => void session.close() },
    { dispose: () => panel?.dispose() },
    vscode.languages.registerCodeLensProvider({ language: LANGUAGE }, lenses),
    vscode.commands.registerCommand(OPEN_STORE_COMMAND, (request?: OpenRequest) => openStore(request)),
    vscode.commands.registerCommand(CLOSE_STORE_COMMAND, () => session.close()),
    vscode.commands.registerCommand(RUN_COMMAND, (statement?: string) => run(typeof statement === 'string' ? statement : undefined)),
    vscode.commands.registerCommand(BEGIN_COMMAND, () => control('begin')),
    vscode.commands.registerCommand(COMMIT_COMMAND, () => control('commit')),
    vscode.commands.registerCommand(ROLLBACK_COMMAND, () => control('rollback')),
    vscode.commands.registerCommand(MENU_COMMAND, menu),
    vscode.commands.registerCommand(EXPAND_COMMAND, (request: { id: string; what: ExpansionWhat; scope: ExpansionScope }) => expand(request)),
    vscode.commands.registerCommand(DETAIL_COMMAND, (id: string) => showDetail(id)),
    vscode.commands.registerCommand(BROWSE_COMMAND, (argument?: unknown) => browse(argument)),
    vscode.commands.registerCommand(HISTORY_COMMAND, (argument?: unknown) => runFromHistory(argument)),
    vscode.commands.registerCommand(SAVE_QUERY_COMMAND, (argument?: { name?: unknown; statement?: unknown; replace?: unknown }) => saveQuery(argument)),
    vscode.commands.registerCommand(RUN_SAVED_COMMAND, (name?: unknown) => runSaved(name)),
    vscode.commands.registerCommand(DELETE_SAVED_COMMAND, (name?: unknown) => deleteSaved(name)),
    vscode.commands.registerCommand(EXPORT_COMMAND, (argument?: { format?: unknown; path?: unknown }) => exportResults(argument)),
    // What a click on a node and a typed search do, for a script or a test: the same handlers the panel's messages reach.
    vscode.commands.registerCommand(GRAPH_SELECT_COMMAND, (id: string | null) => select(typeof id === 'string' ? id : null)),
    vscode.commands.registerCommand(GRAPH_SEARCH_COMMAND, (text: string) => search(typeof text === 'string' ? text : '')),
    vscode.commands.registerCommand(STATE_COMMAND, (): ExplorerSnapshot => ({ state: session.state, model, view, focus, detail, panelOpen: panel !== undefined, history: history.entries, saved: saved.list(), schema: schemaState() })),
  );
  return session;
}
