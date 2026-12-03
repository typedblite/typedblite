import { describe, expect, it } from 'vitest';

import { isFromPanel, isFromSchemaPanel } from '../src/index.js';

describe('what the panel may post', () => {
  it('accepts ready, and a view of the three it has', () => {
    expect(isFromPanel({ type: 'ready' })).toBe(true);
    for (const view of ['log', 'table', 'raw']) expect(isFromPanel({ type: 'view', view })).toBe(true);
  });

  it('refuses anything else, because a webview is outside the extension’s trust', () => {
    for (const message of [undefined, null, 'ready', 1, {}, { type: 'view' }, { type: 'view', view: 'graph' }, { type: 'run', statement: 'x' }, { type: 'view', view: 7 }]) {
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
