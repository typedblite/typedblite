import { describe, expect, it } from 'vitest';

import { newNonce, panelHtml, schemaPanelHtml } from '../src/explorer/panel-html';

describe('the results panel’s page', () => {
  const html = panelHtml({ nonce: 'abc123', cspSource: 'vscode-webview://x', scriptUri: 'vscode-webview://x/out/explorer/panel.js' });

  it('allows one script, by nonce, and nothing else to run', () => {
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("script-src 'nonce-abc123'");
    expect(html).toContain('<script nonce="abc123" src="vscode-webview://x/out/explorer/panel.js"></script>');
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });

  it('has the root the script paints into, with a first-run hint', () => {
    expect(html).toContain('<div id="root"><p class="empty">Run a statement to see its results.</p></div>');
  });
});

describe('the schema graph panel’s page', () => {
  const html = schemaPanelHtml({ nonce: 'abc123', cspSource: 'vscode-webview://x', scriptUri: 'vscode-webview://x/out/explorer/schema-graph.js' });

  it('allows one script, by nonce, and nothing else to run', () => {
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("script-src 'nonce-abc123'");
    expect(html).toContain('<script nonce="abc123" src="vscode-webview://x/out/explorer/schema-graph.js"></script>');
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });

  it('has the element the graph is drawn in, an out-of-date banner that starts hidden, and says only declared edges are drawn', () => {
    expect(html).toContain('<div id="graph">');
    expect(html).toContain('<div id="banner" hidden>');
    expect(html).toContain('Nothing inherited is drawn.');
  });
});

describe('newNonce', () => {
  it('is 32 letters and digits', () => {
    expect(newNonce()).toMatch(/^[A-Za-z0-9]{32}$/);
  });

  it('is different each time', () => {
    expect(newNonce()).not.toBe(newNonce());
  });

  it('is made from the random it is given', () => {
    expect(newNonce(() => 0)).toBe('A'.repeat(32));
  });
});
