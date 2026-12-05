import { beforeEach, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { TypeDBLiteInterpreter } from '../src/interpreter.js';
import { DiagnosticCode, diagnosticOf } from '../src/diagnostics.js';

/**
 * What the write stages (`insert`, `update`, `delete`) and the read stages refuse, each with its diagnostic and the words
 * of its reason. A refusal that changes meaning, or stops happening, fails its row; a refused write changes nothing.
 */
const SCHEMA = [
  'define',
  'attribute name value string; attribute age value integer; attribute code value string @regex("^[A-Z]+$"); attribute score value double;',
  'entity person owns name, owns age, owns code, owns score, plays employment:employee;',
  'entity company owns name, plays employment:employer;',
  'entity abstractly @abstract;',
  'relation employment relates employee, relates employer, owns age;',
].join(' ');
const SEED = 'insert $p isa person, has name "Ann", has age 3; $c isa company, has name "Acme"; (employee: $p, employer: $c) isa employment;';

type Row = readonly [kind: 'write' | 'read', statement: string, code: string, words: RegExp];

const REFUSED: readonly Row[] = [
  ['write', 'match $p isa person; update $p has nothing 1;', DiagnosticCode.unknownAttribute, /Unknown attribute 'nothing'/],
  ['write', 'match $c isa company; update $c has age 4;', DiagnosticCode.unownedAttribute, /Left type 'company' across constraint 'has' is not compatible with right type 'age'/],
  ['write', 'match $e isa employment; update $e links (ghost: $e);', DiagnosticCode.unknownRole, /Role label not found 'ghost'/],
  ['write', 'match $p isa person; insert $p isa person;', DiagnosticCode.mixedPattern, /'\$p' is already bound and cannot be inserted with `isa person`/],
  ['write', 'insert $x isa abstractly;', DiagnosticCode.abstractType, /'abstractly' is abstract and cannot have an instance of its own/],
  ['write', 'insert $x isa person, has code "abc";', DiagnosticCode.constraintViolated, /'code' does not admit this value: it must match @regex/],
  ['write', 'insert $x isa person, has score "x";', DiagnosticCode.valueTypeConflict, /'score' holds a double, and this is a string/],
  ['write', 'insert (employee: $q) isa employment;', DiagnosticCode.danglingRelation, /Refusing a dangling relation: '\$q' is not bound/],
  ['write', 'insert (employee: $q);', DiagnosticCode.mixedPattern, /An inserted relation names its type/],
  ['write', 'insert $x isa person, has age > 3;', DiagnosticCode.mixedPattern, /`has age > …` constrains a match; a write names the value it writes/],
  ['write', 'insert $x isa person, iid 0x1e0000000000000001;', DiagnosticCode.mixedPattern, /cannot be given an iid: an iid is assigned by the database/],
  ['write', 'match $p isa person; $p has name $n; insert $x isa person; let $m = 1;', DiagnosticCode.mixedPattern, /A `let` or a comparison belongs to a `match`, not to a write stage/],
  ['write', 'match $p isa person; delete $_;', DiagnosticCode.mixedPattern, /an anonymous variable `\$_` cannot be deleted/],
  ['write', 'match $p isa person; delete links (employee: $p) of $z;', DiagnosticCode.mixedPattern, /'\$z' is not a relation the `match` bound/],
  ['write', 'match $p isa person; delete links (employee: $p) of $p;', DiagnosticCode.unknownRole, /Type-inference was unable to find compatible types for the pair of variables 'p' & 'p' across a 'links' constraint/],
  ['write', 'match $e isa employment; delete links ($r: $e) of $e;', DiagnosticCode.mixedPattern, /'\$r' is not a role type the `match` bound/],
  ['write', 'match $e isa employment; delete links (employee: $z) of $e;', DiagnosticCode.mixedPattern, /'\$z' is not a thing the `match` bound/],
  ['write', 'match $p isa person; delete has $zz of $p;', DiagnosticCode.mixedPattern, /'\$zz' is not an attribute the `match` bound/],
  ['read', 'match $p isa person; sort $p;', DiagnosticCode.valueTypeConflict, /'p' is a thing; `sort` orders attributes and values/],
  ['read', 'match $p isa person, has age $a; require $zzz;', DiagnosticCode.unboundValue, /'zzz' is not available to `require`/],
  ['read', 'match $p isa person; return first $p;', DiagnosticCode.notImplemented, /does not evaluate `return` yet/],
  ['read', 'match $p isa person; (employee: $p, employer: $c) isa employment, has age == $a;', DiagnosticCode.notImplemented, /does not compare an anonymous relation’s attribute yet/],
  ['read', 'match { $p isa person, has name $n; } or { $p isa company, has name $m; }; select $n;', DiagnosticCode.unprojectableVariable, /'n' was not available in the stage/],
  ['read', 'match $p isa person; try { $p has age $a; }; $a > 1;', DiagnosticCode.unboundValue, /'a' must be bound to a value before it's used/],
  ['read', 'match $p isa person; let $y = $zz + 1;', DiagnosticCode.unboundValue, /'zz' must be bound to a value before it's used/],
  ['read', 'match $p isa person; $p has age $a; $a < $b;', DiagnosticCode.unboundValue, /'b' must be bound to a value before it's used/],
];

describe('statements the engine refuses', () => {
  let engine: TypeDBLiteInterpreter;
  beforeEach(() => {
    engine = new TypeDBLiteInterpreter(':memory:');
    engine.define(SCHEMA);
    engine.execute(SEED);
  });

  for (const [kind, statement, code, words] of REFUSED) {
    it(`refuses ${statement}`, () => {
      assert.throws(
        () => (kind === 'write' ? engine.execute(statement) : engine.query(statement)),
        (error: unknown) => {
          assert.equal(diagnosticOf(error)?.code, code);
          assert.match((error as Error).message, words);
          return true;
        },
      );
    });
  }

  it('changes nothing when a write is refused', () => {
    const count = () => engine.query('match $p isa person; select $p;').rows.length;
    const before = count();
    assert.throws(() => engine.execute('insert $x isa person, has code "abc";'));
    assert.throws(() => engine.execute('insert $x isa abstractly;'));
    assert.equal(count(), before);
  });
});
