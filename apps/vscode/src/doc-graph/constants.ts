/** Open the first workspace folder's store, or refresh the one that is open. Also what the status bar item runs. */
export const OPEN_COMMAND = 'typedblite.docGraph.open';
/** Choose another project directory and open its store. */
export const CHOOSE_COMMAND = 'typedblite.docGraph.chooseStore';
/** What the explorer has read and shows, for the e2e. Hidden from the palette. */
export const STATE_COMMAND = 'typedblite.docGraph.state';
/** The most nodes the explorer reads (ADR-018 D6). */
export const NODE_LIMIT_SETTING = 'typedblite.docGraph.nodeLimit';
export const DEFAULT_NODE_LIMIT = 500;
/** What the panel's messages do, as commands the e2e runs: filter by facets, search the content, select a document, open its file. Hidden from the palette. */
export const FILTER_COMMAND = 'typedblite.docGraph.filter';
export const SEARCH_COMMAND = 'typedblite.docGraph.search';
export const SELECT_COMMAND = 'typedblite.docGraph.select';
export const OPEN_FILE_COMMAND = 'typedblite.docGraph.openFile';
/** Pick another graph of the open store. Hidden from the palette. */
export const CHOOSE_GRAPH_COMMAND = 'typedblite.docGraph.chooseGraph';
