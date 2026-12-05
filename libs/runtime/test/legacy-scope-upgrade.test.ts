import { afterEach, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TypeDBLiteInterpreter } from '../src/interpreter.js';

/**
 * A store written by an earlier build of ADR-006 has `has` without `scope` and a `key_*` index per attribute. Opening it
 * adds the column and the scoped index, drops the per-attribute indexes they replace, and still enforces `@key`.
 */
let directory: string | undefined;
afterEach(() => {
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = undefined;
});

const columnsOfHas = (path: string): string[] => {
  const db = new DatabaseSync(path);
  try {
    return (db.prepare("SELECT name FROM pragma_table_info('has')").all() as Array<{ name: string }>).map((c) => c.name);
  } finally {
    db.close();
  }
};

describe('a store that predates has.scope', () => {
  it('gains the column and the scoped index when it is opened, and keeps its data and its key', () => {
    directory = mkdtempSync(join(tmpdir(), 'typedblite-scope-'));
    const path = join(directory, 'store.db');
    const first = new TypeDBLiteInterpreter(path);
    first.define('define attribute ref value integer; entity person owns ref @key;');
    first.execute('insert $p isa person, has ref 1;');
    first.close();

    const old = new DatabaseSync(path);
    old.exec('DROP INDEX IF EXISTS has_unique_in_scope');
    old.exec('ALTER TABLE has DROP COLUMN scope');
    old.exec('CREATE UNIQUE INDEX key_ref ON has(attribute)');
    old.close();
    assert.ok(!columnsOfHas(path).includes('scope'));

    const reopened = new TypeDBLiteInterpreter(path);
    assert.ok(columnsOfHas(path).includes('scope'));
    assert.equal(reopened.query('match $p isa person, has ref $r; select $r;').rows.length, 1);
    assert.throws(() => reopened.execute('insert $q isa person, has ref 1;'));
    reopened.close();
  });
});
