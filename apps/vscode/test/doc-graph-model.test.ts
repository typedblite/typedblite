import { describe, expect, it } from 'vitest';

import { COSE_LIMIT, NEUTRAL_COLOR, PALETTE, colorsFor, graphModel, kindOf, layoutFor } from '../src/doc-graph/model';
import type { DocEdge, DocNode, StoreRead } from '../src/doc-graph/store';

const node = (id: string, kind?: string, extra: DocNode['facets'] = []): DocNode => ({ nodeId: id, label: id.toUpperCase(), facets: [...(kind === undefined ? [] : [{ name: 'kind', value: kind }]), ...extra] });
const edge = (from: string, to: string, label?: string): DocEdge => ({ edgeId: `${from}|${label ?? ''}|${to}`, sourceNodeId: from, targetNodeId: to, ...(label === undefined ? {} : { label }) });
const read = (over: Partial<StoreRead> = {}): StoreRead => ({
  state: 'read',
  documents: 0,
  graphs: [],
  graph: { graphId: 'acme:documentation', graphName: 'Documentation' },
  nodes: [],
  edges: [],
  totalNodes: 0,
  undrawnNodes: 0,
  totalEdges: 0,
  undrawnEdges: 0,
  ...over,
});

describe('graphModel', () => {
  it('draws a document as a node coloured by its kind, and an edge with its label', () => {
    const nodes = [node('a', 'adr'), node('b', 'guide'), node('c', 'adr')];
    const model = graphModel('acme', read({ nodes, edges: [edge('a', 'b', 'links-to'), edge('b', 'c')], totalNodes: 3, totalEdges: 2 }));
    expect(model.nodes.map((n) => [n.id, n.label, n.kind])).toEqual([['a', 'A', 'adr'], ['b', 'B', 'guide'], ['c', 'C', 'adr']]);
    expect(model.nodes[0]!.color).toBe(model.nodes[2]!.color);
    expect(model.nodes[0]!.color).not.toBe(model.nodes[1]!.color);
    expect(model.edges).toEqual([
      { id: 'a|links-to|b', source: 'a', target: 'b', label: 'links-to' },
      { id: 'b||c', source: 'b', target: 'c' },
    ]);
    expect(model).toMatchObject({ state: 'read', project: 'acme', graphId: 'acme:documentation', notices: [] });
  });

  it('colours a kind it has never heard of like any other, and the same graph the same way every time', () => {
    const nodes = [node('a', 'zzz-never-seen'), node('b', 'adr')];
    const first = graphModel('p', read({ nodes, totalNodes: 2 }));
    const again = graphModel('p', read({ nodes: [...nodes].reverse(), totalNodes: 2 }));
    expect(first.nodes.find((n) => n.kind === 'zzz-never-seen')!.color).toBe(PALETTE[1]);
    expect(first.nodes.find((n) => n.kind === 'adr')!.color).toBe(PALETTE[0]);
    expect(again.nodes.find((n) => n.kind === 'zzz-never-seen')!.color).toBe(PALETTE[1]);
  });

  it('gives the first ten kinds ten different colours, and reuses them in order after that', () => {
    const kinds = Array.from({ length: PALETTE.length + 2 }, (_, i) => `k${String(i).padStart(2, '0')}`);
    const colors = colorsFor(kinds);
    expect(new Set(kinds.slice(0, PALETTE.length).map((k) => colors.get(k))).size).toBe(PALETTE.length);
    expect(colors.get(kinds[PALETTE.length]!)).toBe(PALETTE[0]);
  });

  it('draws a node with no kind in the neutral colour, and a graph with no facets at all', () => {
    const bare: DocNode = { nodeId: 'a', label: 'A' };
    const model = graphModel('p', read({ nodes: [bare, node('b', undefined, [{ name: 'status', value: 'draft' }])], totalNodes: 2 }));
    expect(model.nodes.map((n) => [n.kind, n.color])).toEqual([[undefined, NEUTRAL_COLOR], [undefined, NEUTRAL_COLOR]]);
    expect(model.nodes[1]!.facets).toEqual([{ name: 'status', value: 'draft' }]);
    expect(model.legend).toEqual([{ color: NEUTRAL_COLOR, count: 2 }]);
  });

  it('passes every facet on as it is, whatever it is called', () => {
    const model = graphModel('p', read({ nodes: [node('a', 'adr', [{ name: 'x-weird facet', value: 'v' }])], totalNodes: 1 }));
    expect(model.nodes[0]!.facets).toEqual([{ name: 'kind', value: 'adr' }, { name: 'x-weird facet', value: 'v' }]);
  });

  it('lists the kinds in a legend, the most common first, and the nodes with no kind last', () => {
    const nodes = [node('a', 'guide'), node('b', 'adr'), node('c', 'adr'), node('d'), node('e', 'note'), node('f', 'note'), node('g', 'note')];
    const { legend } = graphModel('p', read({ nodes, totalNodes: 7 }));
    expect(legend.map((entry) => [entry.kind, entry.count])).toEqual([['note', 3], ['adr', 2], ['guide', 1], [undefined, 1]]);
  });

  it('says how many were not drawn, and why', () => {
    const model = graphModel('p', read({ nodes: [node('a', 'adr')], totalNodes: 12000, undrawnNodes: 11999, totalEdges: 30, undrawnEdges: 1 }));
    expect(model.notices).toEqual(['1 document drawn of 12,000: 11,999 not drawn (the node limit).', '1 link to a document that is not drawn, so not drawn either.']);
    expect(model.totals).toEqual({ nodes: 12000, edges: 30, undrawnNodes: 11999, undrawnEdges: 1 });
  });

  it('says so when the store has no documents, or no Documentation graph, or the graph is empty', () => {
    const empty = { documents: 0, graphs: [], nodes: [], edges: [], totalNodes: 0, undrawnNodes: 0, totalEdges: 0, undrawnEdges: 0 } as const;
    expect(graphModel('p', { ...empty, state: 'no-documents' })).toMatchObject({ state: 'no-documents', nodes: [], notices: ['This store has no documents. Run Ingest documentation to fill it.'] });
    expect(graphModel('p', { ...empty, documents: 2, state: 'no-documentation-graph' }).notices).toEqual(['2 documents, but no graph named Documentation. Run Ingest documentation.']);
    expect(graphModel('p', read()).notices).toEqual(['The Documentation graph has no nodes.']);
  });

  it('reads the kind from the facet named kind and no other', () => {
    expect(kindOf(node('a', 'adr'))).toBe('adr');
    expect(kindOf({ nodeId: 'a', label: 'A', facets: [{ name: 'type', value: 'adr' }] })).toBeUndefined();
  });
});

describe('layoutFor', () => {
  it('keeps the force layout while it is quick and changes to a linear one after', () => {
    expect([0, 1, COSE_LIMIT].map(layoutFor)).toEqual(['cose', 'cose', 'cose']);
    expect([COSE_LIMIT + 1, 5000].map(layoutFor)).toEqual(['breadthfirst', 'breadthfirst']);
  });
});
