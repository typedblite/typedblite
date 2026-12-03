// 🔴 What this file exports is what the extension and its webview share. It names what it exports.
export type { Cell, CellRow, Diagnostic, Row, RunResult } from './host-types.js';
export { cellText, DEFAULT_ROW_LIMIT, resultsOf, type ResultsModel, type ResultsOptions, type ResultsView, type TableModel } from './results.js';
export { isFromPanel, type FromPanel, type ToPanel } from './protocol.js';
