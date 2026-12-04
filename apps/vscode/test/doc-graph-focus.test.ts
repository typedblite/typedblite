import { describe, expect, it } from 'vitest';

import { detailOf } from '../src/doc-graph/detail';
import { focusOf } from '../src/doc-graph/focus';
import { graphModel } from '../src/doc-graph/model';
import { HostRequestError } from '../src/host/host-client';
import { searchDocuments } from '../src/doc-graph/search';
import type { DocEdge, DocNode, ReadOperation, StoreRead, StoreReader } from '../src/doc-graph/store';

const node = (id: string, kind: string, status: string): DocNode => ({ nodeId: id, label: id.toUpperCase(), facets: [{ name: 'kind', value: kind }, { name: 'status', value: status }] });
const edge = (from: string, to: string, label = 'links-to'): DocEdge => ({ edgeId: `${from}|${label}|${to}`, sourceNodeId: from, targetNodeId: to, label });
const read: StoreRead = {
  state: 'read',
  documents: 4,
  graphs: [],
  graph: { graphId: 'p:documentation', graphName: 'Documentation' },
  nodes: [node('a', 'adr', 'accepted'), node('b', 'guide', 'accepted'), node('c', 'adr', 'draft'), node('d', 'note', 'draft')],
  edges: [edge('a', 'b'), edge('a', 'c', 'amends'), edge('d', 'a')],
  totalNodes: 4,
  undrawnNodes: 0,
  totalEdges: 3,
  undrawnEdges: 0,
};
const model = graphModel('p', read);
const found = (ids: string[], total = ids.length) => ({ text: 'q', ids, total });

describe('focusOf', () => {
  it('shows everything and highlights nothing when nothing is filtered, searched or selected', () => {
    expect(focusOf(model, { selection: {}, selected: null })).toEqual({ visible: null, highlight: [], selected: null });
  });

  it('shows exactly the nodes the filter keeps', () => {
    expect(focusOf(model, { selection: { kind: ['adr'] }, selected: null }).visible).toEqual(['a', 'c']);
    expect(focusOf(model, { selection: { status: ['draft'] }, selected: null }).visible).toEqual(['c', 'd']);
  });

  it('highlights the nodes a search matched', () => {
    const focus = focusOf(model, { selection: {}, search: found(['b', 'd']), selected: null });
    expect(focus.highlight).toEqual(['b', 'd']);
    expect(focus.notice).toBe('2 documents matched; 2 matches drawn.');
  });

  it('keeps what the filter keeps: the same facets narrow the search', () => {
    const focus = focusOf(model, { selection: { kind: ['adr'] }, search: found(['a', 'b', 'd']), selected: null });
    expect(focus.visible).toEqual(['a', 'c']);
    expect(focus.highlight).toEqual(['a']);
    expect(focus.notice).toBe('3 documents matched; 1 match drawn and not filtered out.');
  });

  it('ignores a hit the node limit left out, and says the search was a page', () => {
    const focus = focusOf(model, { selection: {}, search: { text: 'q', ids: ['a', 'zzz-not-drawn'], total: 500 }, selected: null });
    expect(focus.highlight).toEqual(['a']);
    expect(focus.notice).toBe('500 documents matched (the first 2 of 500 were read); 1 match drawn.');
  });

  it('says why the store refused the text, and highlights nothing', () => {
    const focus = focusOf(model, { selection: {}, search: { text: 'a~b', ids: [], total: 0, refused: 'Search text uses Lucene fuzzy' }, selected: null });
    expect(focus).toEqual({ visible: null, highlight: [], selected: null, notice: 'Search text uses Lucene fuzzy' });
  });

  it('selects a node that is drawn and shown, and no other', () => {
    expect(focusOf(model, { selection: {}, selected: 'b' }).selected).toBe('b');
    expect(focusOf(model, { selection: {}, selected: 'nope' }).selected).toBeNull();
    expect(focusOf(model, { selection: { kind: ['adr'] }, selected: 'b' }).selected).toBeNull();
  });
});

describe('detailOf', () => {
  it('lists a document’s facets and its neighbours in and out, with each edge’s label', () => {
    const detail = detailOf(model, 'a')!;
    expect(detail).toMatchObject({ id: 'a', title: 'A', kind: 'adr' });
    expect(detail.facets).toEqual([{ name: 'kind', value: 'adr' }, { name: 'status', value: 'accepted' }]);
    expect(detail.outgoing).toEqual([{ id: 'b', title: 'B', label: 'links-to' }, { id: 'c', title: 'C', label: 'amends' }]);
    expect(detail.incoming).toEqual([{ id: 'd', title: 'D', label: 'links-to' }]);
  });

  it('is nothing for a document that is not drawn, and empty lists for one with no links', () => {
    expect(detailOf(model, 'zzz')).toBeUndefined();
    expect(detailOf(model, 'b')).toMatchObject({ outgoing: [], incoming: [{ id: 'a' }] });
  });
});

describe('searchDocuments', () => {
  const reader = (answer: (operation: ReadOperation, input?: Record<string, unknown>) => unknown) => (async (operation: ReadOperation, input?: Record<string, unknown>) => answer(operation, input)) as StoreReader;

  it('asks the store to search the content and answers the ids, and what it matched in all', async () => {
    const asked: unknown[] = [];
    const result = await searchDocuments(
      reader((operation, input) => (asked.push([operation, input]), { hits: [{ documentId: 'p:a' }, { documentId: 'p:b' }], total: 7, limit: 50 })),
      '  quiescence  ',
      500,
    );
    expect(result).toEqual({ text: 'quiescence', ids: ['p:a', 'p:b'], total: 7 });
    // The limit is inside the criteria: the data store refuses it beside them.
    expect(asked).toEqual([['document.search', { criteria: { text: 'quiescence', limit: 500 } }]]);
  });

  it('asks nothing for text that is only space', async () => {
    const asked: unknown[] = [];
    expect(await searchDocuments(reader((operation) => asked.push(operation)), '   ', 10)).toEqual({ text: '', ids: [], total: 0 });
    expect(asked).toEqual([]);
  });

  it('returns the store’s refusal of the text, with its reason, and throws anything else', async () => {
    const refused = await searchDocuments(reader(() => Promise.reject(new HostRequestError('document-store-error', 'Search text uses Lucene fuzzy', 'document.search'))), 'a~b', 10);
    expect(refused).toEqual({ text: 'a~b', ids: [], total: 0, refused: 'Search text uses Lucene fuzzy' });
    await expect(searchDocuments(reader(() => Promise.reject(new Error('the process died'))), 'x', 10)).rejects.toThrow('the process died');
  });
});
