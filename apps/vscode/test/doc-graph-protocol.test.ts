import { describe, expect, it } from 'vitest';

import { isFromDocGraphPanel } from '../src/doc-graph/protocol';
import { docGraphPanelHtml } from '../src/doc-graph/panel-html';

const drawn = { nodes: 3, edges: 2, labelledEdges: 1, colors: { adr: '#4e79a7', '': '#8a8a8a' } };

describe('what the Doc-Graph panel may post', () => {
  it('accepts ready, and a report of what it drew', () => {
    expect(isFromDocGraphPanel({ type: 'ready' })).toBe(true);
    expect(isFromDocGraphPanel({ type: 'drawn', drawn })).toBe(true);
    expect(isFromDocGraphPanel({ type: 'drawn', drawn: { nodes: 0, edges: 0, labelledEdges: 0, colors: {} } })).toBe(true);
  });

  it('refuses what is not one of its messages, since a webview is outside the extension’s trust', () => {
    for (const bad of [undefined, null, 'ready', 1, [], {}, { type: 'nope' }, { type: 'drawn' }, { type: 'drawn', drawn: null }, { type: 'execute', command: 'x' }]) {
      expect(isFromDocGraphPanel(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('refuses a report that cannot be true', () => {
    for (const over of [{ nodes: -1 }, { nodes: 1.5 }, { nodes: '3' }, { edges: 2_000_000 }, { labelledEdges: 5 }, { colors: [] }, { colors: null }, { colors: { adr: 7 } }, { colors: { ['k'.repeat(300)]: '#fff' } }]) {
      expect(isFromDocGraphPanel({ type: 'drawn', drawn: { ...drawn, ...over } }), JSON.stringify(over)).toBe(false);
    }
  });
});

describe('what else the Doc-Graph panel may post', () => {
  it('accepts a filter, a search, a selection, an open, and a report of what it shows', () => {
    expect(isFromDocGraphPanel({ type: 'filter', selection: { kind: ['adr'] } })).toBe(true);
    expect(isFromDocGraphPanel({ type: 'filter', selection: {} })).toBe(true);
    expect(isFromDocGraphPanel({ type: 'search', text: 'quiescence' })).toBe(true);
    expect(isFromDocGraphPanel({ type: 'search', text: '' })).toBe(true);
    expect(isFromDocGraphPanel({ type: 'select', id: 'p:a' })).toBe(true);
    expect(isFromDocGraphPanel({ type: 'select', id: null })).toBe(true);
    expect(isFromDocGraphPanel({ type: 'open', id: 'p:a' })).toBe(true);
    expect(isFromDocGraphPanel({ type: 'choose', graphId: 'p:deps' })).toBe(true);
    expect(isFromDocGraphPanel({ type: 'focused', focused: { visible: 3, highlighted: 1, selected: 'p:a' } })).toBe(true);
    expect(isFromDocGraphPanel({ type: 'focused', focused: { visible: 0, highlighted: 0, selected: null } })).toBe(true);
  });

  it('refuses each of them when a field is not what it should be', () => {
    for (const bad of [
      { type: 'filter' },
      { type: 'filter', selection: 'kind' },
      { type: 'filter', selection: { kind: 'adr' } },
      { type: 'search' },
      { type: 'search', text: 7 },
      { type: 'search', text: 'x'.repeat(201) },
      { type: 'select' },
      { type: 'select', id: 7 },
      { type: 'select', id: '' },
      { type: 'open', id: null },
      { type: 'choose' },
      { type: 'choose', graphId: '' },
      { type: 'choose', graphId: 5 },
      { type: 'open' },
      { type: 'open', id: 'x'.repeat(201) },
      { type: 'focused' },
      { type: 'focused', focused: { visible: -1, highlighted: 0, selected: null } },
      { type: 'focused', focused: { visible: 1, highlighted: 0.5, selected: null } },
      { type: 'focused', focused: { visible: 1, highlighted: 0, selected: 3 } },
    ]) {
      expect(isFromDocGraphPanel(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('the Doc-Graph panel’s page', () => {
  const html = docGraphPanelHtml({ nonce: 'abc123', cspSource: 'vscode-webview://x', scriptUri: 'vscode-webview://x/out/doc-graph/doc-graph.js' });

  it('allows one script, by nonce, and nothing else to run', () => {
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("script-src 'nonce-abc123'");
    expect(html).toContain('<script nonce="abc123" src="vscode-webview://x/out/doc-graph/doc-graph.js"></script>');
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });

  it('has the places the script paints into, with a first-run hint', () => {
    expect(html).toContain('<div id="notices" hidden></div>');
    for (const id of ['search', 'search-go', 'search-clear', 'search-notice', 'filters', 'detail']) expect(html, id).toContain(`id="${id}"`);
    expect(html).toContain('<div id="legend"></div>');
    expect(html).toContain('<div id="graph"><p class="empty">Open a store to see its documentation graph.</p></div>');
  });
});
