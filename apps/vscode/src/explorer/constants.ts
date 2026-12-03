export const OPEN_STORE_COMMAND = 'typedblite.explorer.openStore';
export const CLOSE_STORE_COMMAND = 'typedblite.explorer.closeStore';
export const RUN_COMMAND = 'typedblite.explorer.run';
export const BEGIN_COMMAND = 'typedblite.explorer.begin';
export const COMMIT_COMMAND = 'typedblite.explorer.commit';
export const ROLLBACK_COMMAND = 'typedblite.explorer.rollback';
/** Hidden from the palette: what an e2e or another extension reads to see the explorer's state and the panel's model. */
export const STATE_COMMAND = 'typedblite.explorer.state';
/** The status bar item's command: a menu of what can be done to the explorer's store now. */
export const MENU_COMMAND = 'typedblite.explorer.menu';

/** Hidden from the palette: what a click on a graph node, and a typed search, do. For a script or a test. */
export const GRAPH_SELECT_COMMAND = 'typedblite.explorer.graph.select';
export const GRAPH_SEARCH_COMMAND = 'typedblite.explorer.graph.search';

/** The command behind a node's context menu and a double-click, and the one that browses a type. */
export const EXPAND_COMMAND = 'typedblite.explorer.expand';
export const DETAIL_COMMAND = 'typedblite.explorer.detail';
export const BROWSE_COMMAND = 'typedblite.explorer.browse';

/** History, saved queries and export. The ones that take an argument can be given it without a dialog, for a script or a test. */
export const HISTORY_COMMAND = 'typedblite.explorer.history';
export const SAVE_QUERY_COMMAND = 'typedblite.explorer.saveQuery';
export const RUN_SAVED_COMMAND = 'typedblite.explorer.runSaved';
export const DELETE_SAVED_COMMAND = 'typedblite.explorer.deleteSaved';
export const EXPORT_COMMAND = 'typedblite.explorer.export';

export const PANEL_TYPE = 'typedblite.explorer.results';
export const ROW_LIMIT_SETTING = 'typedblite.explorer.rowLimit';
export const NODE_LIMIT_SETTING = 'typedblite.explorer.nodeLimit';

export const SCHEMA_VIEW = 'typedblite.explorer.schema';
export const SCHEMA_REFRESH_COMMAND = 'typedblite.explorer.schema.refresh';
export const SCHEMA_GRAPH_COMMAND = 'typedblite.explorer.schema.graph';
export const SCHEMA_PANEL_TYPE = 'typedblite.explorer.schemaGraph';
/** A context key: whether a store is open, for the view's welcome text and its title buttons. */
export const STORE_OPEN_CONTEXT = 'typedblite.explorer.storeOpen';
