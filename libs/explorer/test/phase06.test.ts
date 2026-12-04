import { describe, expect, it } from 'vitest';

import { exportFilename, graphToJson, History, MAX_NAME_LENGTH, MAX_SAVED_QUERIES, pngPayload, SAVED_QUERIES_KEY, SavedQueries, tableToCsv, tableToJson, type Memento } from '../src/index.js';

const memento = (initial?: unknown): Memento & { data: Map<string, unknown> } => {
  const data = new Map<string, unknown>(initial === undefined ? [] : [[SAVED_QUERIES_KEY, initial]]);
  return { data, get: <T>(key: string, fallback: T): T => (data.has(key) ? (data.get(key) as T) : fallback), update: async (key, value) => void data.set(key, value) };
};

describe('History', () => {
  it('keeps newest first, once each, and no more than its limit', () => {
    const history = new History(3);
    for (const s of ['a', 'b', 'c', 'd']) history.add({ statement: s, at: 1, state: 'ok' });
    expect(history.entries.map((e) => e.statement)).toEqual(['d', 'c', 'b']);
    history.add({ statement: ' c ', at: 2, state: 'rows', rows: 4 });
    expect(history.entries.map((e) => e.statement)).toEqual(['c', 'd', 'b']);
    expect(history.entries[0]).toMatchObject({ state: 'rows', rows: 4, at: 2 });
  });
  it('ignores a blank statement and clears', () => {
    const history = new History();
    history.add({ statement: '  ', at: 1, state: 'ok' });
    expect(history.entries).toHaveLength(0);
    history.add({ statement: 'x', at: 1, state: 'ok' });
    history.clear();
    expect(history.entries).toHaveLength(0);
  });
});

describe('SavedQueries', () => {
  it('saves, lists by name, refuses a name in use unless told to replace, and removes', async () => {
    const queries = new SavedQueries(memento());
    expect(await queries.save('b', 'match $x isa person; select $x;')).toBe('saved');
    expect(await queries.save(' a ', 'match $y isa x; select $y;')).toBe('saved');
    expect(queries.list().map((q) => q.name)).toEqual(['a', 'b']);
    expect(await queries.save('a', 'other')).toBe('exists');
    expect(queries.list()[0]!.statement).toBe('match $y isa x; select $y;');
    expect(await queries.save('a', 'other', { replace: true })).toBe('replaced');
    expect(queries.list()[0]!.statement).toBe('other');
    expect(await queries.remove('a')).toBe(true);
    expect(await queries.remove('a')).toBe(false);
    expect(queries.has('b')).toBe(true);
  });
  it('refuses a bad name, an empty statement and a full store', async () => {
    const queries = new SavedQueries(memento());
    expect(await queries.save('  ', 's')).toMatchObject({ invalid: expect.any(String) });
    expect(await queries.save('n'.repeat(MAX_NAME_LENGTH + 1), 's')).toMatchObject({ invalid: expect.any(String) });
    expect(await queries.save('n', ' ')).toMatchObject({ invalid: expect.any(String) });
    const full = new SavedQueries(memento(Array.from({ length: MAX_SAVED_QUERIES }, (_, i) => ({ name: `q${i}`, statement: 's' }))));
    expect(await full.save('one more', 's')).toMatchObject({ invalid: expect.stringContaining('200') });
    expect(await full.save('q1', 't', { replace: true })).toBe('replaced');
  });
  it('reads damaged data as fewer queries, never an exception', () => {
    expect(new SavedQueries(memento('nonsense')).list()).toEqual([]);
    expect(new SavedQueries(memento([null, 3, { name: 1, statement: 's' }, { name: 'ok', statement: 's' }, { name: '', statement: 's' }, { name: 'e', statement: ' ' }])).list()).toEqual([{ name: 'ok', statement: 's' }]);
  });
});

describe('export', () => {
  const table = { columns: ['p', 'n'], rows: [['person 0x1', 'Ada, "the" first'], ['person 0x2', 'two\nlines']], documents: [], total: 2, hidden: 0 };
  it('writes RFC 4180 CSV', () => {
    expect(tableToCsv(table)).toBe('p,n\r\nperson 0x1,"Ada, ""the"" first"\r\nperson 0x2,"two\nlines"\r\n');
    expect(tableToCsv({ columns: [], rows: [], documents: [], total: 0, hidden: 0 })).toBe('');
  });
  it('writes JSON rows keyed by column, or the fetched documents', () => {
    expect(JSON.parse(tableToJson(table))).toEqual([{ p: 'person 0x1', n: 'Ada, "the" first' }, { p: 'person 0x2', n: 'two\nlines' }]);
    expect(JSON.parse(tableToJson({ columns: [], rows: [], documents: ['{"a":1}'], total: 1, hidden: 0 }))).toEqual([{ a: 1 }]);
  });
  it('writes the graph', () => {
    const graph = { nodes: [{ id: 'n', iid: '0x1', kind: 'entity', type: 'person', label: 'person' }], edges: [], hiddenNodes: 2 } as never;
    expect(JSON.parse(graphToJson(graph))).toMatchObject({ hiddenNodes: 2, edges: [] });
  });
  it('accepts only a PNG data URL of base64', () => {
    expect(pngPayload('data:image/png;base64,iVBORw0KGgo=')).toBe('iVBORw0KGgo=');
    for (const bad of ['data:image/svg+xml;base64,AAAA', 'data:image/png;base64,', 'data:image/png;base64,<script>', 42, undefined, `data:image/png;base64,${'A'.repeat(20_000_001)}`]) expect(pngPayload(bad)).toBeUndefined();
  });
  it('names files from the date', () => {
    const d = new Date('2026-12-03T10:00:00Z');
    expect([exportFilename('csv', d), exportFilename('json', d), exportFilename('graph', d), exportFilename('png', d)]).toEqual([
      'typedblite-results-2026-12-03.csv', 'typedblite-results-2026-12-03.json', 'typedblite-graph-2026-12-03.json', 'typedblite-graph-2026-12-03.png',
    ]);
  });
});
