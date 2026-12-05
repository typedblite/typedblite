import { beforeEach, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { TypeDBLiteInterpreter } from '../src/interpreter.js';
import { DiagnosticCode, diagnosticOf } from '../src/diagnostics.js';

/**
 * insert.feature L560: a match variable with no `isa` is every type that can own what it `has`, so a write that adds an
 * attribute some of those types do not own is refused before any row is written.
 */
const SCHEMA = [
  'define',
  'attribute email value string; attribute name value string;',
  'entity person owns email @key, owns name;',
  'entity company owns name;',
].join(' ');

describe('insert of an attribute a matched type does not own', () => {
  let engine: TypeDBLiteInterpreter;
  beforeEach(() => {
    engine = new TypeDBLiteInterpreter(':memory:');
    engine.define(SCHEMA);
    engine.execute('insert $p isa person, has email "a@x", has name "Ann"; $c isa company, has name "Ann";');
  });

  const refused = (statement: string): { code: string; message: string } => {
    try {
      engine.execute(statement);
    } catch (error) {
      return { code: String(diagnosticOf(error)?.code), message: (error as Error).message };
    }
    return assert.fail(`${statement} was not refused`);
  };

  it('refuses when the variable might be a company, which owns no email', () => {
    const { code, message } = refused('match $x has name $n; insert $x has email "z@x";');
    assert.equal(code, DiagnosticCode.unownedAttribute);
    assert.match(message, /Left type 'company' across constraint 'has' is not compatible with right type 'email'/);
  });

  it('refuses when the variable is a company by its isa', () => {
    const { code, message } = refused('match $x isa company; insert $x has email "z@x";');
    assert.equal(code, DiagnosticCode.unownedAttribute);
    assert.match(message, /'company' does not own 'email'/);
  });

  it('writes nothing when it refuses', () => {
    refused('match $x has name $n; insert $x has email "z@x";');
    assert.equal(engine.query('match $e isa email; select $e;').rows.length, 1);
  });

  it('accepts it once the match says the variable is a person', () => {
    engine.execute('match $x isa person; insert $x has name "Anna";');
    assert.equal(engine.query('match $x isa person, has name "Anna"; select $x;').rows.length, 1);
  });
});
