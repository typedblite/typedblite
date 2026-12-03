import { describe, expect, it } from 'vitest';

import { answerGraph, browseStatement, expansionChoices, expansionQuery, mergeGraphs, safeLabel, type AnswerNode, type CellRow } from '../src/index.js';

const person: AnswerNode = { id: '0x1e01', kind: 'entity', type: 'person', label: 'person', iid: '0x1e01' };
const job: AnswerNode = { id: '0x1f03', kind: 'relation', type: 'employment', label: 'employment', iid: '0x1f03' };
const name: AnswerNode = { id: 'attribute:name:Ada', kind: 'attribute', type: 'name', label: 'Ada', value: 'Ada' };
const statementOf = (query: ReturnType<typeof expansionQuery>): string => ('statement' in query ? query.statement : `REFUSED ${query.refused}`);

describe('the query of an expansion', () => {
  it('pins a node by its iid, and asks one row past the limit to learn whether more exist', () => {
    expect(statementOf(expansionQuery(person, 'attributes', 'node', 100))).toBe('match $x iid 0x1e01; $x has $a; select $x, $a; limit 101;');
    expect(statementOf(expansionQuery(person, 'relations', 'node', 5))).toBe('match $x iid 0x1e01; $r links ($role: $x); select $x, $r, $role; limit 6;');
    expect(statementOf(expansionQuery(job, 'links', 'node', 100))).toBe('match $r iid 0x1f03; $r links ($role: $p); select $r, $role, $p; limit 101;');
  });

  it('reaches every node of a type by the type, with the same limit', () => {
    expect(statementOf(expansionQuery(person, 'attributes', 'type', 100))).toBe('match $x isa person; $x has $a; select $x, $a; limit 101;');
    expect(statementOf(expansionQuery(job, 'links', 'type', 10))).toBe('match $r isa employment; $r links ($role: $p); select $r, $role, $p; limit 11;');
  });

  it('always has a limit, and never reads one that is not a positive whole number', () => {
    for (const what of ['attributes', 'relations'] as const) for (const scope of ['node', 'type'] as const) {
      expect(statementOf(expansionQuery(person, what, scope, 100))).toMatch(/ limit \d+;$/);
    }
    expect(statementOf(expansionQuery(person, 'attributes', 'node', 0))).toMatch(/ limit 2;$/);
    expect(statementOf(expansionQuery(person, 'attributes', 'node', 2.9))).toMatch(/ limit 3;$/);
  });

  it('is a read: every statement matches and selects, and none writes', () => {
    for (const what of ['attributes', 'relations', 'links'] as const) {
      const text = statementOf(expansionQuery(job, what, 'type', 100));
      expect(text).toMatch(/^match /);
      expect(text).not.toMatch(/\b(insert|delete|put|define|undefine|redefine|update)\b/);
    }
  });

  it('refuses what has nothing to expand', () => {
    expect(statementOf(expansionQuery(name, 'attributes', 'node', 100))).toMatch(/^REFUSED An attribute has nothing to expand/);
    expect(statementOf(expansionQuery(person, 'links', 'node', 100))).toMatch(/^REFUSED Only a relation has players/);
  });

  it('never puts text into a statement that is not an iid or a type name the engine gives', () => {
    const hostile = { ...person, iid: '0x1; delete $x;', id: 'x' };
    expect(statementOf(expansionQuery(hostile, 'attributes', 'node', 100))).toMatch(/^REFUSED '0x1; delete \$x;' is not an iid/);
    const hostileType = { ...person, type: 'person; delete $x' };
    expect(statementOf(expansionQuery(hostileType, 'attributes', 'type', 100))).toMatch(/^REFUSED The type name/);
    expect(safeLabel('employment')).toBe('employment');
    expect(safeLabel('part-time_job2')).toBe('part-time_job2');
    expect(safeLabel('a b')).toBeUndefined();
    expect(safeLabel('')).toBeUndefined();
  });
});

describe('what a node offers', () => {
  it('offers nothing for an attribute, links only for a relation, and each thing its own type’s siblings', () => {
    expect(expansionChoices(name)).toEqual([]);
    expect(expansionChoices(person).map((c) => `${c.what}/${c.scope}`)).toEqual(['attributes/node', 'relations/node', 'attributes/type', 'relations/type']);
    expect(expansionChoices(job).map((c) => `${c.what}/${c.scope}`)).toEqual(['attributes/node', 'relations/node', 'links/node', 'attributes/type', 'relations/type', 'links/type']);
    expect(expansionChoices(person).at(-1)!.label).toBe('Load relations of every person');
  });
});

describe('browsing a type', () => {
  it('is a read of the type’s instances with a limit, and refuses a name a statement cannot carry', () => {
    expect(browseStatement('person', 100)).toBe('match $x isa person; select $x; limit 100;');
    expect(browseStatement('person; delete $x', 100)).toBeUndefined();
  });
});

describe('joining an expansion to the graph', () => {
  const row = (iid: string, label: string): CellRow => ({ x: { kind: 'entity', type: 'person', iid }, a: { kind: 'attribute', type: 'name', value: label } });
  const base = answerGraph([{ x: { kind: 'entity', type: 'person', iid: '0x1' } }]);

  it('adds the new nodes and edges, and draws a node already there once', () => {
    const added = answerGraph([row('0x1', 'Ada')]);
    const merged = mergeGraphs(base, added, 500);
    expect(merged.nodes.map((n) => n.id)).toEqual(['0x1', 'attribute:name:Ada']);
    expect(merged.edges).toHaveLength(1);
    expect(mergeGraphs(merged, added, 500)).toEqual(merged);
  });

  it('keeps the bound and counts what it did not draw, with what was not drawn before', () => {
    const added = answerGraph([row('0x1', 'A'), row('0x2', 'B'), row('0x3', 'C')]);
    const merged = mergeGraphs({ ...base, hiddenNodes: 4 }, added, 3);
    expect(merged.nodes).toHaveLength(3);
    expect(merged.hiddenNodes).toBe(4 + 3);
    const drawn = new Set(merged.nodes.map((n) => n.id));
    for (const edge of merged.edges) expect([drawn.has(edge.source), drawn.has(edge.target)]).toEqual([true, true]);
  });
});
