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

export const PANEL_TYPE = 'typedblite.explorer.results';
export const ROW_LIMIT_SETTING = 'typedblite.explorer.rowLimit';

export const SCHEMA_VIEW = 'typedblite.explorer.schema';
export const SCHEMA_REFRESH_COMMAND = 'typedblite.explorer.schema.refresh';
export const SCHEMA_GRAPH_COMMAND = 'typedblite.explorer.schema.graph';
export const SCHEMA_PANEL_TYPE = 'typedblite.explorer.schemaGraph';
/** A context key: whether a store is open, for the view's welcome text and its title buttons. */
export const STORE_OPEN_CONTEXT = 'typedblite.explorer.storeOpen';
