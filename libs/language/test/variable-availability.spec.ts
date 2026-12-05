import { describe, expect, it } from 'vitest';
import { validate } from './parse.js';

/**
 * Which variables a later stage can name. The validator says so in TypeDB's own words, for a variable no `match`
 * bound, for one an earlier stage dropped, and for `$_`, which can never be named.
 */
const SCHEMA = 'define attribute name value string; attribute discount value integer; entity person owns name; relation friendship relates friend, owns discount; person plays friendship:friend;\n';
const messages = async (statement: string) => (await validate(SCHEMA + statement)).map((d) => String(d.message));

describe('a variable a stage cannot name', () => {
  it('says a variable an earlier `select` dropped was deleted, reduced or deselected', async () => {
    const all = (await messages('match $p isa person, has name $n; select $p; select $n;')).join('\n');
    expect(all).toMatch(/The variable 'n' was not available in the stage: an earlier stage deleted, reduced or deselected/);
  });

  it('says a variable no match bound was never bound', async () => {
    const all = (await messages('match $p isa person; select $p; select $zz;')).join('\n');
    expect(all).toMatch(/The variable 'zz' was not available in the stage: `select` names '\$zz', which the `match` never bound/);
  });

  it('refuses `$_` to select or reduce by, once', async () => {
    for (const statement of ['match $p isa person, has name $_; select $_;', 'match $p isa person; reduce $c = count($_);']) {
      const all = await messages(statement);
      expect(all.filter((m) => /A non-anonymous variable is expected/.test(m))).toHaveLength(1);
    }
  });
});

describe('a variable a pattern binds', () => {
  for (const statement of [
    'match (friend: $p) isa friendship, has discount $d; select $d;',
    'match $x isa friendship, links (friend: $p); select $p;',
    'match $k isa person; person sub $s; select $s;',
    'match entity $e; select $e;',
    'match $p isa person; try { $p has name $n; }; select $n;',
    'given $x: integer; match $y isa person; select $x;',
  ]) {
    it(`can be selected: ${statement}`, async () => {
      expect(await messages(statement)).toEqual([]);
    });
  }

  it('names what is missing when an anonymous relation binds a value the select misspells', async () => {
    const all = (await messages('match (friend: $p) isa friendship, has discount $d; select $q;')).join('\n');
    expect(all).toMatch(/The variable 'q' was not available/);
  });
});

describe('reserved identifiers', () => {
  it('names the reserved word and how to qualify it', async () => {
    const { isReservedKeyword, reservedKeywordMessage } = await import('../src/typeqlite-validator.js');
    expect(isReservedKeyword('match')).toBe(true);
    expect(isReservedKeyword('project-id')).toBe(false);
    expect(reservedKeywordMessage('match')).toMatch(/'match' is a reserved TypeQLite keyword.*\[DEX31\].*Qualify it/s);
  });
});
