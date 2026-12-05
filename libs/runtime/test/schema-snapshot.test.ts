import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TypeDBLiteInterpreter } from '../src/interpreter.js';

const SCHEMA = [
  'define',
  'attribute name value string;',
  'attribute age value integer;',
  'entity person owns name @card(0..1), owns age, plays friendship:friend;',
  'entity student sub person;',
  'relation friendship relates friend;',
].join(' ');

describe('schemaSnapshot', () => {
  it('lists every kind of declaration, sorted', () => {
    const engine = new TypeDBLiteInterpreter(':memory:');
    assert.equal(engine.hasSchema, false);
    engine.define(SCHEMA);
    assert.equal(engine.hasSchema, true);
    const snapshot = engine.schemaSnapshot();
    assert.deepEqual(snapshot.types, [...snapshot.types].sort());
    assert.deepEqual(snapshot.relations, ['friendship']);
    assert.deepEqual(snapshot.attributes, ['age', 'name']);
    assert.deepEqual(snapshot.owns, [
      { owner: 'person', attribute: 'age' },
      { owner: 'person', attribute: 'name' },
    ]);
    assert.deepEqual(snapshot.parents, [{ type: 'student', parent: 'person' }]);
    assert.deepEqual(snapshot.valueTypes, [
      { attribute: 'age', valueType: 'integer' },
      { attribute: 'name', valueType: 'string' },
    ]);
    assert.deepEqual(snapshot.roles, [{ relation: 'friendship', role: 'friend' }]);
    assert.deepEqual(snapshot.plays, [{ player: 'person', role: 'friendship:friend' }]);
    assert.ok(snapshot.annotations.some((a) => a.category === 'card' && a.subject.includes('person')));
  });

  it('survives a reopen of a file-backed database', () => {
    const dir = mkdtempSync(join(tmpdir(), 'typedblite-snapshot-'));
    try {
      const path = join(dir, 'db.sqlite');
      const first = new TypeDBLiteInterpreter(path);
      first.define(SCHEMA);
      const before = first.schemaSnapshot();
      first.close();
      const again = new TypeDBLiteInterpreter(path);
      assert.deepEqual(again.schemaSnapshot(), before);
      again.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
