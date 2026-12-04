import { describe, expect, it } from 'vitest';

import { MAX_FACET_NAMES, facetOptions, isFiltering, matches, readSelection, visibleIds } from '../src/doc-graph/facets';

const node = (id: string, ...facets: [string, string][]) => ({ id, facets: facets.map(([name, value]) => ({ name, value })) });
const nodes = [
  node('a', ['kind', 'adr'], ['status', 'accepted'], ['tags', 'x'], ['tags', 'y'], ['date', '2026-01-02']),
  node('b', ['kind', 'guide'], ['status', 'accepted'], ['x-never-seen', 'v1']),
  node('c', ['kind', 'adr'], ['status', 'draft']),
  node('d'),
];

describe('facetOptions', () => {
  it('offers every name the nodes hold, with its values and how many nodes carry each', () => {
    expect(facetOptions(nodes)).toEqual([
      { name: 'date', values: [{ value: '2026-01-02', count: 1 }] },
      { name: 'kind', values: [{ value: 'adr', count: 2 }, { value: 'guide', count: 1 }] },
      { name: 'status', values: [{ value: 'accepted', count: 2 }, { value: 'draft', count: 1 }] },
      { name: 'tags', values: [{ value: 'x', count: 1 }, { value: 'y', count: 1 }] },
      // A name the explorer has never heard of is offered like any other.
      { name: 'x-never-seen', values: [{ value: 'v1', count: 1 }] },
    ]);
  });

  it('counts a repeated facet once, and offers nothing for a graph with no facets', () => {
    expect(facetOptions([node('a', ['tags', 'x'], ['tags', 'x'])])).toEqual([{ name: 'tags', values: [{ value: 'x', count: 1 }] }]);
    expect(facetOptions([node('a'), node('b')])).toEqual([]);
    expect(facetOptions([])).toEqual([]);
  });

  it('does not mistake a name that holds a separator for two', () => {
    const options = facetOptions([node('a', ['a|b', 'c'], ['a', 'b|c'])]);
    expect(options.map((o) => [o.name, o.values.map((v) => v.value)])).toEqual([['a', ['b|c']], ['a|b', ['c']]]);
  });
});

describe('a filter keeps exactly the nodes whose facets match', () => {
  const ids = (selection: Record<string, string[]>) => visibleIds(nodes, selection);

  it('does not filter when nothing is chosen, and says so with null rather than a list of everything', () => {
    expect(ids({})).toBeNull();
    expect(ids({ kind: [] })).toBeNull();
    expect(isFiltering({ kind: [] })).toBe(false);
  });

  it('keeps the nodes that hold a chosen value of a chosen name', () => {
    expect(ids({ kind: ['adr'] })).toEqual(['a', 'c']);
    expect(ids({ status: ['draft'] })).toEqual(['c']);
    expect(ids({ tags: ['y'] })).toEqual(['a']);
    expect(ids({ date: ['2026-01-02'] })).toEqual(['a']);
  });

  it('takes any of the values chosen for one name, and all of the names chosen', () => {
    expect(ids({ kind: ['adr', 'guide'] })).toEqual(['a', 'b', 'c']);
    expect(ids({ kind: ['adr'], status: ['accepted'] })).toEqual(['a']);
    expect(ids({ kind: ['guide'], status: ['draft'] })).toEqual([]);
  });

  it('filters by a facet name it has never heard of, and drops a node that lacks the name', () => {
    expect(ids({ 'x-never-seen': ['v1'] })).toEqual(['b']);
    expect(matches(node('d'), { kind: ['adr'] })).toBe(false);
  });

  it('keeps nothing for a value no node holds', () => {
    expect(ids({ kind: ['nope'] })).toEqual([]);
  });
});

describe('readSelection', () => {
  it('takes a selection and keeps only the names with values', () => {
    expect(readSelection({ kind: ['adr'], status: [] })).toEqual({ kind: ['adr'] });
    expect(readSelection({})).toEqual({});
  });

  it('refuses what is not one, and what is too large, since a webview is outside the extension’s trust', () => {
    for (const bad of [null, undefined, 'kind', 3, [], { kind: 'adr' }, { kind: [1] }, { kind: [null] }, { kind: [['adr']] }, { ['k'.repeat(300)]: ['a'] }, { kind: ['v'.repeat(300)] }]) {
      expect(readSelection(bad), JSON.stringify(bad)).toBeUndefined();
    }
    expect(readSelection(Object.fromEntries(Array.from({ length: MAX_FACET_NAMES + 1 }, (_, i) => [`n${i}`, ['v']])))).toBeUndefined();
  });
});
