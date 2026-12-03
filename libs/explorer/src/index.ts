// 🔴 What this file exports is what the extension and its webview share. It names what it exports.
export type { Cell, CellRow, ControlResult, Diagnostic, HostCaller, LocatedStatement, Row, RunResult, SessionInfo } from './host-types.js';
export { cellText, DEFAULT_ROW_LIMIT, resultsOf, type ResultsModel, type ResultsOptions, type ResultsView, type TableModel } from './results.js';
export { isFromPanel, type FromPanel, type ToPanel } from './protocol.js';
export { escapeHtml, renderResults } from './render.js';
export { statementAt, type Position } from './statements.js';
export { ExplorerSession, NoStoreError, type ControlOutcome, type ExplorerState, type SchemaSource, type StoreChoice } from './explorer-session.js';
