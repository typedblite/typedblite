/**
 * The results panel's page: a shell with a root element and one script, under a Content Security Policy that allows only that script.
 * Everything in the root is `renderResults`' escaped HTML, set by the script; there is no inline script, so a value from a store that
 * somehow got through the escaping still could not run.
 *
 * Pure, so it is unit-tested (the panel itself is `vscode.window.createWebviewPanel`, which is e2e's).
 */
export function panelHtml(options: { readonly nonce: string; readonly cspSource: string; readonly scriptUri: string }): string {
  const { nonce, cspSource, scriptUri } = options;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>TypeDBLite results</title>
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); padding: 0 12px; }
  .tabs { display: flex; gap: 4px; margin: 8px 0; border-bottom: 1px solid var(--vscode-panel-border); }
  .tab { background: none; border: none; color: var(--vscode-foreground); padding: 6px 12px; cursor: pointer; opacity: .7; border-bottom: 2px solid transparent; }
  .tab.export { margin-left: auto; }
  .tab.active { opacity: 1; border-bottom-color: var(--vscode-focusBorder); }
  pre { font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); white-space: pre-wrap; margin: 0; }
  .state-refused { color: var(--vscode-errorForeground); }
  table { border-collapse: collapse; font-family: var(--vscode-editor-font-family); }
  th, td { border: 1px solid var(--vscode-panel-border); padding: 3px 10px; text-align: left; }
  th { background: var(--vscode-editorWidget-background); }
  .more, .empty { opacity: .8; }
  .graph-bar { display: flex; gap: 12px; align-items: center; margin: 4px 0 8px; }
  #graph-search { flex: 0 1 320px; padding: 3px 6px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); }
  .graph-count, .legend { opacity: .8; font-size: 90%; }
  .graph-body { position: relative; display: flex; gap: 8px; min-width: 0; }
  #graph-host { flex: 1 1 0; min-width: 0; height: 60vh; min-height: 240px; border: 1px solid var(--vscode-panel-border); }
  .detail { flex: 0 0 280px; max-height: 60vh; overflow: auto; padding: 0 12px; border: 1px solid var(--vscode-panel-border); }
  .detail h3, .detail h4 { margin: 8px 0 4px; }
  .detail .iid { opacity: .7; margin: 0; font-family: var(--vscode-editor-font-family); }
  .detail ul { margin: 0; padding-left: 18px; }
  .menu { position: absolute; z-index: 5; display: flex; flex-direction: column; background: var(--vscode-menu-background, var(--vscode-editorWidget-background)); color: var(--vscode-menu-foreground, var(--vscode-foreground)); border: 1px solid var(--vscode-menu-border, var(--vscode-panel-border)); box-shadow: 0 2px 8px #0006; }
  .menu button { background: none; border: none; color: inherit; text-align: left; padding: 4px 12px; cursor: pointer; }
  .menu button:hover { background: var(--vscode-menu-selectionBackground, var(--vscode-list-hoverBackground)); }
</style>
</head>
<body>
<div id="root"><p class="empty">Run a statement to see its results.</p></div>
<script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}

/**
 * The schema graph panel's page: a banner (shown when the schema is out of date), a legend, and the element Cytoscape draws into,
 * under the same Content Security Policy as the results panel: one script, by nonce. Cytoscape draws on a canvas and sets no inline
 * script; its labels are drawn as canvas text, so a type name could not be markup.
 */
export function schemaPanelHtml(options: { readonly nonce: string; readonly cspSource: string; readonly scriptUri: string }): string {
  const { nonce, cspSource, scriptUri } = options;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>TypeDBLite schema</title>
<style>
  html, body { height: 100%; margin: 0; }
  body { display: flex; flex-direction: column; font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); }
  #banner { padding: 6px 12px; background: var(--vscode-inputValidation-warningBackground); border-bottom: 1px solid var(--vscode-inputValidation-warningBorder); }
  #legend { padding: 6px 12px; opacity: .8; font-size: 90%; }
  #graph { flex: 1; min-height: 0; }
  .empty { padding: 12px; opacity: .8; }
</style>
</head>
<body>
<div id="banner" hidden>The schema has changed since this was drawn. Refresh the schema view to draw it again.</div>
<div id="legend">Declared edges only: <b>sub</b> (hollow arrow), <b>owns</b> (to an attribute), <b>relates</b> (to a role), <b>plays</b> (dashed). Nothing inherited is drawn.</div>
<div id="graph"><p class="empty">Open a store to see its schema.</p></div>
<script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}

/** A nonce for one page: random, and unguessable by a script that did not get it from the extension. */
export function newNonce(random: () => number = Math.random): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({ length: 32 }, () => alphabet[Math.floor(random() * alphabet.length)]).join('');
}
