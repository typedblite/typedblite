import { beforeEach, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { TypeDBLiteInterpreter } from '../src/interpreter.js';
import { DiagnosticCode, diagnosticOf } from '../src/diagnostics.js';

/**
 * What an expression refuses, and the arithmetic it has not covered elsewhere. Each refusal row names the query, the
 * diagnostic and the words of its reason, so a refusal that changes meaning, or stops happening, fails.
 */
const SCHEMA = [
  'define',
  'attribute n value integer; attribute d value decimal; attribute s value string; attribute b value boolean; attribute f value double;',
  'entity thing owns n, owns d, owns s, owns b, owns f;',
  'fun twice($x: integer) -> integer: match let $y = $x * 2; return first $y;',
].join(' ');
const ROW = 'insert $t isa thing, has n 7, has d 2.5dec, has s "abc", has b true, has f 1.5;';

const REFUSED: ReadonlyArray<readonly [query: string, code: string, words: RegExp]> = [
  ['match $t isa thing, has n $n; let $m = $n % 0; select $m;', DiagnosticCode.valueOutOfRange, /Modulo by zero/],
  ['match $t isa thing, has b $b; let $m = $b + 1; select $m;', DiagnosticCode.valueTypeConflict, /A boolean is not a number/],
  ['match $t isa thing, has s $s; let $m = $s + 1; select $m;', DiagnosticCode.valueTypeConflict, /A string is not a number/],
  ['match $t isa thing; let $m = nothing(1); select $m;', DiagnosticCode.unknownFunction, /Unknown function 'nothing'/],
  ['match $t isa thing, has n $n; let $m = twice($n, 2); select $m;', DiagnosticCode.functionArity, /expects '1' arguments but received '2'/],
  ['match $t isa thing, has b $b; $b < true; select $t;', DiagnosticCode.valueTypeConflict, /Cannot order booleans: '<'/],
  ['match $t isa thing, has b $b; $b >= false; select $t;', DiagnosticCode.valueTypeConflict, /Cannot order booleans: '>='/],
  ['match $t isa thing, has n $n; $n like "7"; select $t;', DiagnosticCode.valueTypeConflict, /`like` compares strings, and this is a integer/],
  ['match $t isa thing, has n $n; $n contains "7"; select $t;', DiagnosticCode.valueTypeConflict, /`contains` compares strings/],
  ['match $t isa thing, has d $d; let $m = 100000000000000000000.0dec * 100000000000000000000.0dec; select $m;', DiagnosticCode.valueOutOfRange, /Decimal overflow/],
  ['match $t isa thing, has n $n; let $m = max($n, "x"); select $m;', DiagnosticCode.valueTypeConflict, /Function 'max' expects matching argument types/],
  ['match $t isa thing, has n $n; let $m = len($n); select $m;', DiagnosticCode.valueTypeConflict, /cannot be applied to arguments of type 'integer'/],
  ['match $t isa thing, has n $n; $n == 2024-01-01; select $t;', DiagnosticCode.notImplemented, /does not compare date values yet/],
  ['match $t isa thing; let $m = label($t); select $m;', DiagnosticCode.valueTypeConflict, /The variable 't' is a thing, not a value/],
];

const ANSWERED: ReadonlyArray<readonly [query: string, type: string, raw: string]> = [
  ['match $t isa thing, has d $d; let $m = $d - 1.0dec; select $m;', 'decimal', '1.5'],
  ['match $t isa thing, has f $f; let $m = $f ^ 2.0; select $m;', 'double', '2.25'],
  ['match $t isa thing, has n $n; let $m = twice($n); select $m;', 'integer', '14'],
  ['match $t isa thing, has n $n; let $m = abs($n); select $m;', 'integer', '7'],
];

describe('expressions', () => {
  let engine: TypeDBLiteInterpreter;
  beforeEach(() => {
    engine = new TypeDBLiteInterpreter(':memory:');
    engine.define(SCHEMA);
    engine.execute(ROW);
  });

  for (const [query, code, words] of REFUSED) {
    it(`refuses ${query}`, () => {
      assert.throws(
        () => engine.query(query),
        (error: unknown) => {
          assert.equal(diagnosticOf(error)?.code, code);
          assert.match((error as Error).message, words);
          return true;
        },
      );
    });
  }

  for (const [query, type, raw] of ANSWERED) {
    it(`answers ${query}`, () => {
      const [row] = engine.query(query).rows;
      const cell = row?.['m'] as unknown as { kind: string; type: string; raw: string } | undefined;
      assert.deepEqual([cell?.kind, cell?.type, cell?.raw], ['value', type, raw]);
    });
  }

  it('keeps a row that satisfies <=', () => {
    assert.equal(engine.query('match $t isa thing, has n $n; $n <= 7; select $t;').rows.length, 1);
    assert.equal(engine.query('match $t isa thing, has n $n; $n <= 6; select $t;').rows.length, 0);
  });
});
