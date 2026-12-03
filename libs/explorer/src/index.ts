// 🔴 What this file exports is what the extension and its webview share. It names what it exports.
export type { Cell, CellRow, ControlResult, Diagnostic, HostCaller, LocatedStatement, Row, RunResult, SchemaSnapshot, SessionInfo } from './host-types.js';
export { cellText, DEFAULT_ROW_LIMIT, resultsOf, type ResultsModel, type ResultsOptions, type ResultsView, type TableModel } from './results.js';
export { isFromPanel, isFromSchemaPanel, MAX_SEARCH_LENGTH, type FromPanel, type FromSchemaPanel, type ToPanel, type ToSchemaPanel } from './protocol.js';
export { escapeHtml, renderDetail, renderResults } from './render.js';
export { statementAt, type Position } from './statements.js';
export { ExplorerSession, NoStoreError, type ControlOutcome, type ExplorerState, type SchemaSource, type StoreChoice } from './explorer-session.js';
export { schemaGraph, schemaTree, type SchemaEdge, type SchemaEdgeKind, type SchemaGraph, type SchemaNode, type SchemaNodeKind, type SchemaTreeItem, type SchemaTreeKind } from './schema.js';
export { answerGraph, DEFAULT_NODE_LIMIT, neighbourhood, searchGraph, type AnswerEdge, type AnswerEdgeKind, type AnswerGraph, type AnswerGraphOptions, type AnswerNode, type AnswerNodeKind, type GraphFocus } from './answer-graph.js';
export { browseStatement, expansionChoices, expansionQuery, mergeGraphs, safeLabel, type ExpansionChoice, type ExpansionQuery, type ExpansionScope, type ExpansionWhat } from './expansion.js';
export { detailOf, type DetailAnswers, type ThingDetail } from './detail.js';
