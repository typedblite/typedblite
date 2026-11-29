import { beforeEach, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { TypeDBLiteInterpreter } from '../src/interpreter.js';

/**
 * Two relations may each have a role of one name which specialize different roles. A role in `links (…)` matches
 * those specializing it **in the relation that has them**: matching them by name alone made `c`, the `country` of
 * `in-region` and so located, a place too, because `in-country` has a `country` which is a place. TypeDB's social
 * network example is written this way.
 */
const SCHEMA = [
  'define',
  'attribute name, value string;',
  'relation location, relates place, relates located;',
  'relation in-region, sub location, relates region as place, relates country as located;',
  'relation in-country, sub location, relates country as place, relates state as located;',
  // A kind of one of them inherits its roles, and what they specialize.
  'relation in-nation, sub in-country;',
  'entity area, owns name, plays in-region:region, plays in-region:country, plays in-country:country, plays in-country:state;',
].join('\n');

let engine: TypeDBLiteInterpreter;

beforeEach(() => {
  engine = new TypeDBLiteInterpreter(':memory:');
  engine.define(SCHEMA);
  engine.execute(
    'insert $r isa area, has name "r"; $c isa area, has name "c"; $s isa area, has name "s"; $t isa area, has name "t";' +
      ' (region: $r, country: $c) isa in-region; (country: $c, state: $s) isa in-country; (country: $c, state: $t) isa in-nation;',
  );
});

const pairs = (query: string): string[] =>
  engine
    .query(`${query} $x has name $xn; $p has name $pn; select $xn, $pn;`)
    .rows.map((row) => `${row['xn']!.asString()} in ${row['pn']!.asString()}`)
    .sort();

describe('a role of a name two relations use', () => {
  it('stands, through the parent relation, only for what it specializes in its own relation', () => {
    assert.deepEqual(pairs('match location (located: $x, place: $p);'), ['c in r', 's in c', 't in c']);
  });

  it('never finds a thing located in itself', () => {
    assert.deepEqual(engine.query('match location (located: $x, place: $x); select $x;').rows, []);
  });

  it('is the same with one player given, which is looked for by another path', () => {
    assert.deepEqual(pairs('match $p has name "c"; location (located: $x, place: $p);'), ['s in c', 't in c']);
    assert.deepEqual(pairs('match $x has name "c"; location (located: $x, place: $p);'), ['c in r']);
  });

  it('still matches by its own name in either relation', () => {
    assert.equal(engine.query('match location (country: $c); select $c;').rows.length, 1);
    assert.deepEqual(pairs('match in-country (country: $p, state: $x);'), ['s in c', 't in c']);
  });
});
