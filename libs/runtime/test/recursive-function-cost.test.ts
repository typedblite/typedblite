import { beforeAll, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { TypeDBLiteInterpreter } from '../src/interpreter.js';

/**
 * A recursive function's calls with the same arguments are answered once within a query. TypeDB's social network walks
 * down its places with a function whose body binds every place and then calls itself for each child, for each of them:
 * without remembering, two levels of 55 places took 90 seconds and three did not finish.
 */
const SCHEMA = [
  'define',
  'attribute name, value string;',
  'entity place, owns name @key, plays inside:inner, plays inside:outer;',
  'relation inside, relates inner, relates outer;',
  'fun below($place: place) -> { place }:',
  '  match $child isa place;',
  '    { inside (inner: $child, outer: $place); } or',
  '    { inside (inner: $middle, outer: $place); let $child in below($middle); };',
  '  return { $child };',
].join('\n');

// A tree four levels deep, each place with three inside it: 121 places.
const DEPTH = 4;
const names: string[] = ['p'];
const edges: Array<[string, string]> = [];
for (let level = 0, from = ['p']; level < DEPTH; level++) {
  from = from.flatMap((parent) =>
    [0, 1, 2].map((i) => {
      const name = `${parent}${i}`;
      names.push(name);
      edges.push([name, parent]);
      return name;
    }),
  );
}

let engine: TypeDBLiteInterpreter;

beforeAll(() => {
  engine = new TypeDBLiteInterpreter(':memory:');
  engine.define(SCHEMA);
  for (const name of names) engine.execute(`insert $p isa place, has name "${name}";`);
  for (const [inner, outer] of edges) {
    engine.execute(`match $i isa place, has name "${inner}"; $o isa place, has name "${outer}"; insert (inner: $i, outer: $o) isa inside;`);
  }
});

const below = (name: string): string[] =>
  engine
    .query(`match $p isa place, has name "${name}"; let $c in below($p); $c has name $n; select $n;`)
    .rows.map((row) => row['n']!.asString())
    .sort();

describe('a recursive function over a tree', () => {
  it('answers every place below, each once, in good time', { timeout: 60_000 }, () => {
    assert.deepEqual(below('p'), names.filter((name) => name !== 'p').sort());
  });

  it('sees what was written since the last query', () => {
    engine.execute('insert $p isa place, has name "new";');
    engine.execute('match $i isa place, has name "new"; $o isa place, has name "p000"; insert (inner: $i, outer: $o) isa inside;');
    assert.ok(below('p000').includes('new'));
  });

  it('sees what the pipeline asking has itself written', () => {
    engine.execute('insert $o isa place, has name "outer"; $i isa place, has name "inner";');
    // `below($o)` is asked before the write, when nothing is below, and again after it with the same argument.
    engine.execute(
      'match $o isa place, has name "outer"; $i isa place, has name "inner"; not { let $none in below($o); };' +
        ' insert (inner: $i, outer: $o) isa inside;' +
        ' match $x isa place, has name "outer"; let $c in below($x);' +
        ' insert $m isa place, has name "seen";',
    );
    assert.equal(engine.query('match $p isa place, has name "seen"; select $p;').rows.length, 1);
  });
});
