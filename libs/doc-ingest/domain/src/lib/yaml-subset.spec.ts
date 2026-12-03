import { describe, expect, it } from 'vitest';

import { parseFrontMatter } from './yaml-subset.js';

const parse = (...lines: string[]) => parseFrontMatter(lines, 2, 'docs/a.md');
const values = (...lines: string[]) => Object.fromEntries(parse(...lines).entries.map((entry) => [entry.key, entry.values]));

describe('scalars', () => {
  it('reads plain, single-quoted and double-quoted scalars', () => {
    expect(values('a: plain text', "b: 'single quoted'", 'c: "double quoted"')).toEqual({
      a: ['plain text'],
      b: ['single quoted'],
      c: ['double quoted'],
    });
  });

  it('keeps a date, a number and a boolean as the string that was written', () => {
    expect(values('date: 2026-12-02', 'n: 42', 'flag: true', 'nothing: null')).toEqual({
      date: ['2026-12-02'],
      n: ['42'],
      flag: ['true'],
      nothing: ['null'],
    });
  });

  it('reads escapes inside quotes, and a colon or hash inside a quoted scalar', () => {
    expect(values("a: 'it''s'", 'b: "say \\"hi\\""', 'c: "x: y # z"')).toEqual({ a: ["it's"], b: ['say "hi"'], c: ['x: y # z'] });
  });

  it('ends a plain scalar at a trailing comment but keeps a # with no space before it', () => {
    expect(values('a: value # a comment', 'b: c#sharp')).toEqual({ a: ['value'], b: ['c#sharp'] });
  });

  it('allows a comment after a quoted scalar', () => {
    expect(values('a: "x" # note')).toEqual({ a: ['x'] });
  });
});

describe('lists', () => {
  it('reads an inline list, including an empty one and items with spaces', () => {
    expect(values('a: [Founder, TypeDBLite maintainers]', 'b: []', 'c: [one]')).toEqual({
      a: ['Founder', 'TypeDBLite maintainers'],
      b: [],
      c: ['one'],
    });
  });

  it('reads quoted items in an inline list, and a trailing comma', () => {
    expect(values(`a: ['x', "y z",]`)).toEqual({ a: ['x', 'y z'] });
  });

  it('reads `- item` lines under a key, indented or not', () => {
    expect(values('a:', '  - one', '  - two words', 'b:', '- c', 'd: e')).toEqual({ a: ['one', 'two words'], b: ['c'], d: ['e'] });
  });
});

describe('the block', () => {
  it('skips blank lines and comment lines', () => {
    expect(values('# a comment', '', 'a: b', '   # indented comment')).toEqual({ a: ['b'] });
  });

  it('reads a key with nothing after it and no list as having no values', () => {
    expect(values('a:', 'b: c')).toEqual({ a: [], b: ['c'] });
  });

  it('records the line each key is on', () => {
    expect(parse('a: 1', '', 'b: 2').entries.map((entry) => entry.line)).toEqual([2, 4]);
  });

  it('reads an empty block as no entries and no problem', () => {
    expect(parse()).toEqual({ entries: [] });
  });

  it('gives no facets and one named problem for a line it cannot read', () => {
    const parsed = parse('a: 1', 'this is prose', 'b: 2');
    expect(parsed.entries).toEqual([]);
    expect(parsed.problem).toEqual({ type: 'malformed-front-matter', file: 'docs/a.md', line: 3, detail: expect.any(String) });
  });
});

describe('malformed front matter is named, never thrown', () => {
  const cases: [string, string[], number, RegExp][] = [
    ['a nested map', ['a: 1', 'parent:', '  child: 2'], 4, /nested map/],
    ['a nested map in a list', ['a:', '  - b: c'], 3, /nested map/],
    ['an anchor', ['a: &x one'], 2, /anchor/],
    ['an alias', ['a: *x'], 2, /alias/],
    ['a literal block scalar', ['a: |', '  text'], 2, /block scalar/],
    ['a folded block scalar', ['a: >-', '  text'], 2, /block scalar/],
    ['a tab for indentation', ['a:', '\t- b'], 3, /tab/],
    ['an unterminated bracket', ['a: [one, two'], 2, /never closed/],
    ['an unterminated double quote', ['a: "oops'], 2, /never closed/],
    ['an unterminated single quote', ["a: 'oops"], 2, /never closed/],
    ['text after a closing quote', ['a: "x" y'], 2, /closing quote/],
    ['an empty list item', ['a: [x, , y]'], 2, /empty/],
  ];

  it.each(cases)('%s gives no entries and one problem with the file, the line and the reason', (_name, lines, line, reason) => {
    const parsed = parseFrontMatter(lines, 2, 'docs/a.md');
    expect(parsed.entries).toEqual([]);
    expect(parsed.problem).toMatchObject({ type: 'malformed-front-matter', file: 'docs/a.md', line });
    expect(parsed.problem?.detail).toMatch(reason);
  });

  it('reports only the first thing wrong', () => {
    const parsed = parseFrontMatter(['a: |', 'b: &x', 'c: [oops'], 2, 'docs/a.md');
    expect(parsed.problem?.line).toBe(2);
  });
});

describe('a key that appears twice', () => {
  it('is malformed, naming the line of the second, rather than letting the last win silently', () => {
    const parsed = parseFrontMatter(['status: draft', 'owner: x', 'status: accepted'], 2, 'docs/a.md');
    expect(parsed.entries).toEqual([]);
    expect(parsed.problem).toMatchObject({ type: 'malformed-front-matter', line: 4, detail: expect.stringContaining('"status" appears twice') });
  });

  it('compares keys ignoring case, since facet names are lower-cased', () => {
    expect(parseFrontMatter(['Status: a', 'status: b'], 2, 'docs/a.md').problem?.line).toBe(3);
  });
});

describe('a comma inside a quoted item', () => {
  it('belongs to the item, in either quote style, and does not split it', () => {
    expect(values(`a: ["one, two", 'three, four', five]`)).toEqual({ a: ['one, two', 'three, four', 'five'] });
  });

  it('still splits an unquoted item at its comma', () => {
    expect(values('a: [one, two]')).toEqual({ a: ['one', 'two'] });
  });
});
