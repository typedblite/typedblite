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
  #notices { padding: 6px 12px; background: var(--vscode-inputValidation-infoBackground); border-bottom: 1px solid var(--vscode-inputValidation-infoBorder); }
  #notices p { margin: 2px 0; }
  #legend { display: flex; flex-wrap: wrap; gap: 4px 14px; padding: 6px 12px; font-size: 90%; }
  .chip { display: inline-flex; align-items: center; gap: 5px; }
  .swatch { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
  #graph { flex: 1; min-height: 0; }
  .empty { padding: 12px; opacity: .8; }
</style>
</head>
<body>
<div id="notices" hidden></div>
<div id="legend"></div>
<div id="graph"><p class="empty">Open a store to see its documentation graph.</p></div>
<script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
