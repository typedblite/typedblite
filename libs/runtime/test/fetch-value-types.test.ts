import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { TypeDBLiteInterpreter } from '../src/interpreter.js';
import { diagnosticOf } from '../src/diagnostics.js';

/** How `fetch` writes each value type into a document (fetch.feature), and what it refuses to read attributes from. */
const SCHEMA = [
  'define',
  'attribute b value boolean; attribute z value datetime-tz; attribute z2 value datetime-tz; attribute dur value duration;',
  'attribute dd value decimal; attribute dt value datetime;',
  'entity thing owns b, owns z, owns z2, owns dur, owns dd, owns dt;',
].join(' ');
const ROW = 'insert $t isa thing, has b true, has z 2024-05-06T07:08:09+0100, has z2 2024-05-06T07:08:09 Europe/London, has dur P1DT2H3.5S, has dd 1.50dec, has dt 2024-05-06T07:08:09.123456789;';

const open = (): TypeDBLiteInterpreter => {
  const engine = new TypeDBLiteInterpreter(':memory:');
  engine.define(SCHEMA);
  engine.execute(ROW);
  return engine;
};

describe('fetch writes a value as TypeDB does', () => {
  it('a boolean is a JSON boolean, a datetime keeps its nanoseconds, a decimal and a duration are text', () => {
    const document = open().query('match $t isa thing; fetch { "b": $t.b, "z": $t.z, "z2": $t.z2, "dur": $t.dur, "dd": $t.dd, "dt": $t.dt };').documents?.[0];
    assert.deepEqual(document, {
      b: true,
      z: '2024-05-06T07:08:09.000000000+01:00',
      z2: '2024-05-06T07:08:09.000000000 Europe/London',
      dur: 'P1DT2H3.500000000S',
      dd: '1.5dec',
      dt: '2024-05-06T07:08:09.123456789',
    });
  });

  it('writes a bound attribute variable and a list of one the same way', () => {
    const engine = open();
    assert.deepEqual(engine.query('match $t isa thing, has b $b; fetch { "x": $b };').documents, [{ x: true }]);
    assert.deepEqual(engine.query('match $t isa thing, has dd $d; fetch { "x": $d };').documents, [{ x: '1.5dec' }]);
    assert.deepEqual(engine.query('match $t isa thing; fetch { "x": [ $t.b ] };').documents, [{ x: [true] }]);
  });

  it('reads a sub-query in a list as documents of its own', () => {
    assert.deepEqual(open().query('match $t isa thing; fetch { "x": [ match $u isa thing; fetch { "y": $u.b }; ] };').documents, [{ x: [{ y: true }] }]);
  });

  it('refuses to read attributes from a value', () => {
    assert.throws(
      () => open().query('match $t isa thing; let $n = 5; fetch { "x": $n.b };'),
      (error: unknown) => {
        assert.match((error as Error).message, /'n' is not an entity or a relation, and has no attributes to fetch/);
        assert.ok(diagnosticOf(error));
        return true;
      },
    );
  });
});
