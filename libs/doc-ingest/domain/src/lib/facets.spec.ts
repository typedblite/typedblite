import { describe, expect, it } from 'vitest';

import { facetsOf } from './facets.js';
import type { FrontMatterEntry } from './yaml-subset.js';

const entry = (key: string, values: string[], line = 2): FrontMatterEntry => ({ key, values, line });
const file = 'docs/a.md';

describe('facets from keys', () => {
  it('gives one facet for a scalar, with the name and value lower-cased', () => {
    expect(facetsOf([entry('Status', ['Accepted'])], file)).toEqual({ facets: [{ name: 'status', value: 'accepted' }], problems: [] });
  });

  it('gives one facet per item of a list, never one for the list', () => {
    const { facets } = facetsOf([entry('owners', ['Founder', 'TypeDBLite maintainers', 'Third'])], file);
    expect(facets).toEqual([
      { name: 'owners', value: 'founder' },
      { name: 'owners', value: 'typedblite maintainers' },
      { name: 'owners', value: 'third' },
    ]);
  });

  it('gives no facet for an empty scalar, an empty list or an empty item', () => {
    expect(facetsOf([entry('a', []), entry('b', ['']), entry('c', ['  '])], file).facets).toEqual([]);
  });

  it('keeps one facet where a name and value are repeated', () => {
    expect(facetsOf([entry('a', ['x', 'X']), entry('A', ['x'])], file).facets).toEqual([{ name: 'a', value: 'x' }]);
  });

  it('keeps the title and kind keys as facets too', () => {
    expect(facetsOf([entry('kind', ['adr']), entry('title', ['A Title'])], file).facets.map((f) => f.name)).toEqual(['kind', 'title']);
  });

  it('names a key that cannot be a facet name, and keeps the others', () => {
    const result = facetsOf([entry('a:b', ['x'], 4), entry('', ['y'], 5), entry('ok', ['z'])], file);
    expect(result.facets).toEqual([{ name: 'ok', value: 'z' }]);
    expect(result.problems).toEqual([
      { type: 'invalid-facet-name', file, line: 4, detail: expect.stringContaining('a:b') },
      { type: 'invalid-facet-name', file, line: 5, detail: expect.any(String) },
    ]);
  });
});
