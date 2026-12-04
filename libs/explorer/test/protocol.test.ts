import { describe, expect, it } from 'vitest';

import { isFromPanel, isFromSchemaPanel, MAX_PNG_CHARACTERS, MAX_SEARCH_LENGTH } from '../src/index.js';

describe('the export messages', () => {
  it('accepts the Export button and a picture that is a string within the limit, and nothing else', () => {
    expect(isFromPanel({ type: 'export' })).toBe(true);
    expect(isFromPanel({ type: 'png', dataUrl: 'data:image/png;base64,AAAA' })).toBe(true);
    for (const bad of [{ type: 'png' }, { type: 'png', dataUrl: 7 }, { type: 'png', dataUrl: 'x'.repeat(MAX_PNG_CHARACTERS + 1) }]) expect(isFromPanel(bad)).toBe(false);
  });
});

describe('what the panel may post', () => {
  it('accepts ready, and a view of the three it has', () => {
    expect(isFromPanel({ type: 'ready' })).toBe(true);
    for (const view of ['log', 'table', 'graph', 'raw']) expect(isFromPanel({ type: 'view', view })).toBe(true);
  });

  it('accepts a node clicked, the background clicked, and a search', () => {
    expect(isFromPanel({ type: 'select', id: '0x1e01' })).toBe(true);
    expect(isFromPanel({ type: 'select', id: null })).toBe(true);
    expect(isFromPanel({ type: 'search', text: 'ada' })).toBe(true);
    expect(isFromPanel({ type: 'search', text: '' })).toBe(true);
  });

  it('refuses a selection or a search that is not text, or is too long', () => {
    for (const message of [{ type: 'select' }, { type: 'select', id: 7 }, { type: 'search' }, { type: 'search', text: 7 }, { type: 'search', text: 'x'.repeat(MAX_SEARCH_LENGTH + 1) }, { type: 'select', id: 'x'.repeat(MAX_SEARCH_LENGTH + 1) }]) {
      expect(isFromPanel(message)).toBe(false);
    }
  });

  it('refuses anything else, because a webview is outside the extension’s trust', () => {
    for (const message of [undefined, null, 'ready', 1, {}, { type: 'view' }, { type: 'view', view: 'chart' }, { type: 'run', statement: 'x' }, { type: 'view', view: 7 }]) {
      expect(isFromPanel(message)).toBe(false);
    }
  });
});

describe('what the schema graph panel may post', () => {
  it('accepts ready, and nothing else', () => {
    expect(isFromSchemaPanel({ type: 'ready' })).toBe(true);
    for (const message of [undefined, null, 'ready', {}, { type: 'view', view: 'log' }, { type: 'run', statement: 'x' }]) expect(isFromSchemaPanel(message)).toBe(false);
  });
});

describe('what the panel may post to explore', () => {
  it('accepts an expansion of a kind and a scope it knows, and a detail', () => {
    for (const what of ['attributes', 'relations', 'links']) for (const scope of ['node', 'type']) expect(isFromPanel({ type: 'expand', id: '0x1', what, scope })).toBe(true);
    expect(isFromPanel({ type: 'detail', id: '0x1' })).toBe(true);
  });

  it('refuses an expansion that names something else, and one with no node', () => {
    for (const message of [
      { type: 'expand', id: '0x1', what: 'everything', scope: 'node' },
      { type: 'expand', id: '0x1', what: 'attributes', scope: 'all' },
      { type: 'expand', what: 'attributes', scope: 'node' },
      { type: 'expand', id: 7, what: 'attributes', scope: 'node' },
      { type: 'expand', id: 'x'.repeat(MAX_SEARCH_LENGTH + 1), what: 'attributes', scope: 'node' },
      { type: 'detail' },
      { type: 'detail', id: null },
    ]) {
      expect(isFromPanel(message)).toBe(false);
    }
  });
});
