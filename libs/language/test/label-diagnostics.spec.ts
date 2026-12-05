import { describe, expect, it } from 'vitest';
import { validate } from './parse.js';

/**
 * A plain-ID label (ADR-008 D5) is checked against the schema the workspace can see: a type, an attribute, a role
 * through its relation. Each statement names something that is not there, in a different place a label can stand, and
 * must say so; a name that is there says nothing.
 */
const SCHEMA = 'define attribute name value string; entity person owns name; relation friendship relates friend; person plays friendship:friend;\n';

const messages = async (statement: string) => (await validate(SCHEMA + statement)).map((d) => String(d.message));

describe('labels the workspace does not define', () => {
  const UNKNOWN: ReadonlyArray<readonly [string, RegExp]> = [
    ['redefine ghost label other;', /No type 'ghost' is defined in this workspace/],
    ['redefine friendship:ghost label buddy;', /No relation 'friendship' in this workspace relates a role 'ghost'/],
    ['redefine person sub ghost;', /No type 'ghost' is defined in this workspace/],
    ['undefine owns ghost from person;', /No attribute type 'ghost' is defined in this workspace/],
    ['undefine sub ghost from person;', /No type 'ghost' is defined in this workspace/],
    ['undefine ghost;', /No type 'ghost' is defined in this workspace/],
    ['undefine relates ghost from friendship;', /No relation 'friendship' in this workspace relates a role 'ghost'/],
    ['match $x isa friendship (ghost: $y); select $x;', /No relation 'friendship' in this workspace relates a role 'ghost'/],
    ['match (ghost: $y) isa ghosts; select $y;', /No relation type 'ghosts' is defined in this workspace/],
    ['match entity ghost; select $x;', /No entity type 'ghost' is defined in this workspace/],
    ['match person sub ghost; select $x;', /No type 'ghost' is defined in this workspace/],
  ];
  for (const [statement, words] of UNKNOWN) {
    it(`${statement} is flagged`, async () => {
      expect((await messages(statement)).some((m) => words.test(m))).toBe(true);
    });
  }

  it('flags an unresolved supertype and an unresolved owned attribute as unresolved references', async () => {
    expect((await messages('define entity a sub ghost;')).join('\n')).toMatch(/Could not resolve reference to EntityDef named 'ghost'/);
    expect((await messages('define person owns ghost;')).join('\n')).toMatch(/Could not resolve reference to AttributeDef named 'ghost'/);
  });
});

describe('labels the workspace does define', () => {
  for (const statement of [
    'redefine person label other;',
    'redefine friendship:friend label buddy;',
    'match $x isa friendship (friend: $y); select $x;',
    'match (friend: $y) isa friendship; select $y;',
    'match $x isa! person; select $x;',
  ]) {
    it(`${statement} says nothing`, async () => {
      expect(await messages(statement)).toEqual([]);
    });
  }
});
