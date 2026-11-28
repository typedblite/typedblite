// A function answers entities and relations, and the caller uses them in further patterns
// (https://github.com/typedblite/typedblite/issues/120).
import { beforeAll, describe, expect, it } from 'vitest';

import { TypeDBLiteInterpreter } from '../src/index.js';

const SCHEMA = `define
  attribute name, value string;
  attribute size, value integer;
  entity place @abstract, owns name, plays locating:location, plays locating:located;
  entity city sub place;
  entity country sub place;
  entity person, owns name, plays friendship:friend;
  relation locating, relates location, relates located;
  relation friendship, relates friend @card(0..), owns size;

  fun transitive_places($place: place) -> { place }:
    match
      {
        locating (located: $place, location: $parent);
      } or {
        locating (located: $place, location: $middle);
        let $parent in transitive_places($middle);
      };
    return { $parent };

  fun people_named($wanted: string) -> { person }:
    match
      $p isa person, has name == $wanted;
    return { $p };
`;

let database: TypeDBLiteInterpreter;

beforeAll(() => {
  database = new TypeDBLiteInterpreter(':memory:');
  database.define(SCHEMA);
  database.execute(`insert
    $france isa country, has name "France";
    $paris isa city, has name "Paris";
    $louvre isa city, has name "Louvre";
    locating (located: $paris, location: $france);
    locating (located: $louvre, location: $paris);
    $ada isa person, has name "Ada";
    $bo isa person, has name "Bo";
    $cy isa person, has name "Cy";
    friendship (friend: $ada, friend: $bo), has size 2;`);
});

const names = (query: string, variable = 'n') =>
  database.query(query).rows.map((row) => String((row as Record<string, unknown>)[variable])).sort();

describe('a function that returns things', () => {
  const ALL = `with fun everyone() -> { person }: match $p isa person; return { $p };`;

  it('binds a thing the caller reads from', () => {
    expect(names(`${ALL} match let $p in everyone(); $p has name $n; select $n;`)).toEqual(['Ada', 'Bo', 'Cy']);
    // Written the other way round, it means the same.
    expect(names(`${ALL} match $p has name $n; let $p in everyone(); select $n;`)).toEqual(['Ada', 'Bo', 'Cy']);
  });

  it('joins what it returns with the relations it plays in', () => {
    expect(names(`${ALL} match let $p in everyone(); friendship (friend: $p); $p has name $n; select $n;`)).toEqual(['Ada', 'Bo']);
  });

  it('filters a variable something else binds', () => {
    expect(names(`match $p isa person, has name $n; let $p in people_named("Cy"); select $n;`)).toEqual(['Cy']);
  });

  it('takes arguments the same match binds', () => {
    expect(
      names(`match $start isa city, has name "Louvre"; let $up in transitive_places($start); $up has name $n; select $n;`),
    ).toEqual(['France', 'Paris']);
  });

  it('can be fetched from', () => {
    const answer = database.query(`${ALL} match let $p in everyone(); friendship (friend: $p); fetch { "name": $p.name };`);
    expect((answer as { documents?: unknown[] }).documents).toEqual(expect.arrayContaining([{ name: 'Ada' }, { name: 'Bo' }]));
  });

  it('returns relations, and one thing by first', () => {
    const pairs = `with fun friendships() -> { friendship }: match $f isa friendship; return { $f };`;
    expect(names(`${pairs} match let $f in friendships(); $f has size $n; select $n;`)).toEqual(['2']);
    const one = `with fun someone($wanted: string) -> person: match $p isa person, has name == $wanted; return first $p;`;
    expect(names(`${one} match let $p = someone("Bo"); $p has name $n; select $n;`)).toEqual(['Bo']);
    expect(names(`${one} match let $p = someone("Nobody"); $p has name $n; select $n;`)).toEqual([]);
  });

  it('returns a thing beside a value', () => {
    const both = `with fun named() -> { person, string }: match $p isa person, has name $n; return { $p, $n };`;
    expect(names(`${both} match let $p, $given in named(); friendship (friend: $p); $p has name $n; select $n;`)).toEqual(['Ada', 'Bo']);
  });

  it('is called in a negation and in a branch', () => {
    expect(names(`match $p isa person, has name $n; not { let $p in people_named("Cy"); }; select $n;`)).toEqual(['Ada', 'Bo']);
    expect(
      names(`match $p isa person, has name $n; { let $p in people_named("Ada"); } or { let $p in people_named("Bo"); }; select $n;`),
    ).toEqual(['Ada', 'Bo']);
  });

  it('is refused where a value is needed', () => {
    const query = `with fun someone() -> person: match $p isa person; return first $p; match let $x = 1 + someone(); select $x;`;
    expect(() => database.query(query)).toThrow(/thing/);
  });

  it('is refused by name when the data loops, and answers again afterwards', () => {
    const looped = new TypeDBLiteInterpreter(':memory:');
    looped.define(SCHEMA);
    looped.execute(`insert $a isa city, has name "a"; $b isa city, has name "b"; $c isa city, has name "c";
      locating (located: $a, location: $b); locating (located: $b, location: $a); locating (located: $c, location: $a);`);
    const query = (from: string) =>
      looped.query(`match $s isa city, has name "${from}"; let $up in transitive_places($s); $up has name $n; select $n;`);
    expect(() => query('c')).toThrow(/round a loop in the data/);
    // Nothing is left over from the refused calls.
    expect(() => query('c')).toThrow(/round a loop in the data/);
  });

  it('is refused when its argument is never bound', () => {
    expect(() => database.query(`match let $up in transitive_places($nowhere); select $up;`)).toThrow(/must be bound/);
  });

  it('is refused when a stream is assigned as one value', () => {
    expect(() => database.query(`${ALL} match let $p = everyone(); select $p;`)).toThrow(/returns a stream/);
  });
});
