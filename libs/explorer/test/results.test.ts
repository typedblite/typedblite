import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { cellText, DEFAULT_ROW_LIMIT, resultsOf, type Cell, type RunResult } from '../src/index.js';

/** Real answers of the engine host (`fixtures/capture.mjs`), so what is tested is what the host sends. */
const runs = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'runs.json'), 'utf8')) as Record<string, { statement: string; result: RunResult }>;
const model = (name: string, options?: { rowLimit?: number }) => resultsOf(runs[name]!.statement, runs[name]!.result, options);

describe('the Table', () => {
  it('has the columns in the order the host answered them, and a row for each answer', () => {
    const { table, state } = model('read');
    expect(state).toBe('rows');
    expect(table?.columns).toEqual(['p', 'n']);
    expect(table?.rows).toEqual([[expect.stringMatching(/^person 0x[0-9a-f]+$/), 'Ada']]);
    expect(table).toMatchObject({ total: 1, hidden: 0, documents: [] });
  });

  it('shows an attribute as its value, a thing as its type and iid, and a role as its label', () => {
    expect(cellText({ kind: 'attribute', type: 'name', value: 'Ada' })).toBe('Ada');
    expect(cellText({ kind: 'entity', type: 'person', iid: '0x1e01' })).toBe('person 0x1e01');
    expect(cellText({ kind: 'relation', type: 'employment', iid: '0x1f01' })).toBe('employment 0x1f01');
    expect(cellText({ kind: 'type', label: 'employment:employee' })).toBe('employment:employee');
    expect(cellText({ kind: 'value', valueType: 'integer', value: '1' })).toBe('1');
    expect(cellText({ kind: 'text', value: 'x' } satisfies Cell)).toBe('x');
    const { table } = model('relation');
    // The engine answered `select $e, $r, $x` as x, r, e: the Table keeps the host's order (see TableModel.columns).
    expect([...table!.columns].sort()).toEqual(['e', 'r', 'x']);
    const role = table!.columns.indexOf('r');
    expect(table?.rows.map((row) => row[role])).toEqual(expect.arrayContaining(['employment:employee', 'employment:employer']));
  });

  it('tabulates a reducer, and a write that answers rows', () => {
    expect(model('reduce').table).toMatchObject({ columns: ['c'], rows: [['1']] });
    expect(model('write')).toMatchObject({ state: 'ok', table: { total: 1 } });
  });

  it('falls back to the rows the host sent when it sent no structure', () => {
    const plain = { ...runs['read']!.result } as Record<string, unknown>;
    delete plain['cells'];
    const { table } = resultsOf('q', plain as unknown as RunResult);
    expect(table?.rows).toEqual([[expect.stringMatching(/^entity:person:#\d+$/), 'Ada']]);
  });

  it('carries a fetch as documents, with no rows', () => {
    const { table } = model('fetch');
    expect(table).toMatchObject({ columns: [], rows: [], total: 0, hidden: 0 });
    expect(table?.documents).toHaveLength(1);
    expect(JSON.parse(table!.documents[0]!)).toEqual({ name: 'Ada' });
  });

  it('is absent when there is nothing to tabulate: a define, and a read that matched nothing', () => {
    expect(model('define')).toMatchObject({ state: 'ok' });
    expect(model('define').table).toBeUndefined();
    expect(model('empty').table).toBeUndefined();
  });

  it('shows at most the row limit, and says how many it did not (invariant 4)', () => {
    const shown = model('many');
    expect(DEFAULT_ROW_LIMIT).toBe(100);
    expect(shown.table).toMatchObject({ total: 151, hidden: 51 });
    expect(shown.table?.rows).toHaveLength(100);
    expect(shown.log.at(-1)).toBe('51 more row(s) not shown: the Table shows 100.');
    const small = model('many', { rowLimit: 10 });
    expect(small.table).toMatchObject({ total: 151, hidden: 141 });
    expect(small.table?.rows).toHaveLength(10);
    expect(model('read').log.join('\n')).not.toContain('not shown');
  });
});

describe('the Log', () => {
  it('starts with the statement, then what the engine said about the run', () => {
    const { log } = model('read');
    expect(log[0]).toBe('match $p isa person, has name $n; select $p, $n;');
    expect(log[1]).toMatch(/^Matched 1 row\(s\)/);
  });

  it('says what a fetch fetched', () => {
    expect(model('fetch').log[1]).toMatch(/^Fetched 1 document\(s\)/);
  });
});

describe('a refusal', () => {
  it('is a state, with its reason in the Log, and no Table', () => {
    const refused = model('refused');
    expect(refused.state).toBe('refused');
    expect(refused.table).toBeUndefined();
    expect(refused.log[0]).toBe('match $x isa nothing; select $x;');
    expect(refused.log.at(-1)).toMatch(/^Refused \(engine\): /);
  });
});

describe('the Raw view', () => {
  it('is the host answer as JSON, whole', () => {
    for (const name of Object.keys(runs)) expect(JSON.parse(model(name).raw)).toEqual(runs[name]!.result);
  });
});
