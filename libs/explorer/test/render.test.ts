import { describe, expect, it } from 'vitest';

import { escapeHtml, renderResults, type ResultsModel } from '../src/index.js';

const model: ResultsModel = {
  state: 'rows',
  statement: 'match $p isa person; select $p;',
  log: ['match $p isa person; select $p;', 'Matched 1 row(s)'],
  table: { columns: ['p', 'n'], rows: [['person 0x1e01', 'Ada']], documents: [], total: 1, hidden: 0 },
  raw: '{\n  "kind": "rows"\n}',
};

describe('renderResults', () => {
  it('marks the view that is showing as the active tab, and offers the four', () => {
    const html = renderResults(model, 'table');
    expect(html.match(/data-view="(log|table|graph|raw)"/g)).toEqual(['data-view="log"', 'data-view="table"', 'data-view="graph"', 'data-view="raw"']);
    expect(html).toContain('class="tab active" data-view="table"');
    expect(html).not.toContain('class="tab active" data-view="log"');
  });

  it('offers Export… in every view', () => {
    for (const view of ['log', 'table', 'graph', 'raw'] as const) expect(renderResults(model, view)).toContain('id="export"');
  });

  it('shows the Log, the Table and the Raw JSON', () => {
    expect(renderResults(model, 'log')).toContain('Matched 1 row(s)');
    const table = renderResults(model, 'table');
    expect(table).toContain('<th>p</th><th>n</th>');
    expect(table).toContain('<td>person 0x1e01</td><td>Ada</td>');
    expect(renderResults(model, 'raw')).toContain('&quot;kind&quot;: &quot;rows&quot;');
  });

  it('says how many rows the Table did not show, and shows a fetch’s documents', () => {
    const html = renderResults({ ...model, table: { columns: [], rows: [], documents: ['{"name":"Ada"}'], total: 151, hidden: 51 } }, 'table');
    expect(html).toContain('51 more row(s) not shown (151 in all).');
    expect(html).toContain('<pre class="document">{&quot;name&quot;:&quot;Ada&quot;}</pre>');
    expect(html).not.toContain('<table>');
  });

  it('says so when there is no table', () => {
    expect(renderResults({ ...model, table: undefined }, 'table')).toContain('Nothing to show as a table.');
  });

  it('marks the Log with the state, so a refusal can be styled', () => {
    expect(renderResults({ ...model, state: 'refused' }, 'log')).toContain('state-refused');
  });

  it('never lets a value from a store become markup', () => {
    const hostile = '<img src=x onerror="alert(1)"><script>boom()</script>';
    const evil: ResultsModel = {
      state: 'rows',
      statement: hostile,
      log: [hostile],
      table: { columns: [hostile], rows: [[hostile]], documents: [hostile], total: 1, hidden: 0 },
      raw: hostile,
    };
    for (const view of ['log', 'table', 'graph', 'raw'] as const) {
      const html = renderResults(evil, view);
      expect(html).not.toContain('<img');
      expect(html).not.toContain('<script');
      // The Graph tab shows no value from the store: the webview draws the nodes on a canvas.
      if (view !== 'graph') expect(html).toContain('&lt;');
    }
  });

  it('escapes the five characters', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });
});

describe('the Graph tab', () => {
  const graph = { nodes: [{ id: '0x1', kind: 'entity' as const, type: 'person', label: 'person', iid: '0x1' }], edges: [], hiddenNodes: 3 };

  it('has a search box, the counts with what was not drawn, the element to draw into, and the legend', () => {
    const html = renderResults({ ...model, graph }, 'graph');
    expect(html).toContain('id="graph-search"');
    expect(html).toContain('1 node(s), 0 edge(s), 3 not drawn');
    expect(html).toContain('id="graph-host"');
    expect(html).toContain('id="detail"');
    expect(html).toContain('drawn only where a row of the answer states it');
  });

  it('says so when the answer holds nothing to draw', () => {
    expect(renderResults(model, 'graph')).toContain('This answer holds no things to draw.');
    expect(renderResults(model, 'graph')).not.toContain('graph-host');
  });
});
