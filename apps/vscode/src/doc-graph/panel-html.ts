/**
 * The Doc-Graph panel's page: a notices strip, a legend, and the element Cytoscape draws into, under a Content Security Policy that
 * allows one script, by nonce, and nothing else. Cytoscape draws on a canvas and sets no inline script, and the notices and the legend
 * are set as text, so a document title that is markup could not run.
 *
 * Pure, so it is unit-tested (the panel itself is `vscode.window.createWebviewPanel`, which is e2e's).
 */
export function docGraphPanelHtml(options: { readonly nonce: string; readonly cspSource: string; readonly scriptUri: string }): string {
  const { nonce, cspSource, scriptUri } = options;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Doc-Graph</title>
<style>
  html, body { height: 100%; margin: 0; }
  body { display: flex; flex-direction: column; font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); }
  #bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 6px 12px; border-bottom: 1px solid var(--vscode-panel-border); }
  #search { flex: 0 1 280px; padding: 3px 6px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); }
  button { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); border: none; padding: 3px 10px; cursor: pointer; }
  button:hover { background: var(--vscode-button-secondaryHoverBackground); }
  button.link { background: none; color: var(--vscode-textLink-foreground); padding: 0; text-align: left; }
  #search-notice { opacity: .85; font-size: 90%; }
  #notices { padding: 6px 12px; background: var(--vscode-inputValidation-infoBackground); border-bottom: 1px solid var(--vscode-inputValidation-infoBorder); }
  #notices p { margin: 2px 0; }
  #legend { display: flex; flex-wrap: wrap; gap: 4px 14px; padding: 6px 12px; font-size: 90%; }
  .chip { display: inline-flex; align-items: center; gap: 5px; }
  .swatch { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
  #main { flex: 1; min-height: 0; display: flex; }
  #filters { flex: 0 0 220px; overflow: auto; padding: 4px 12px; border-right: 1px solid var(--vscode-panel-border); font-size: 90%; }
  #filters[hidden], #detail[hidden] { display: none; }
  #filters summary { cursor: pointer; margin: 6px 0 2px; font-weight: 600; }
  #filters label { display: flex; gap: 6px; align-items: center; margin: 1px 0 1px 8px; }
  #graph { flex: 1; min-width: 0; }
  #detail { flex: 0 0 280px; overflow: auto; padding: 0 12px; border-left: 1px solid var(--vscode-panel-border); font-size: 90%; }
  #detail h3, #detail h4 { margin: 10px 0 4px; }
  #detail ul { margin: 0; padding-left: 18px; }
  .empty { padding: 12px; opacity: .8; }
</style>
</head>
<body>
<div id="bar"><select id="graph-pick" aria-label="Graph" hidden></select><input id="search" type="search" placeholder="Search the documents" aria-label="Search the documents" maxlength="200"><button id="search-go">Search</button><button id="search-clear">Clear</button><span id="search-notice"></span></div>
<div id="notices" hidden></div>
<div id="legend"></div>
<div id="main">
<div id="filters" hidden></div>
<div id="graph"><p class="empty">Open a store to see its documentation graph.</p></div>
<div id="detail" hidden></div>
</div>
<script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
