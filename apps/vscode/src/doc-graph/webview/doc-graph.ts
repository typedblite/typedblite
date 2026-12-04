/// <reference lib="dom" />
import cytoscape from 'cytoscape';

import type { Detail } from '../detail.js';
import type { FilterSelection } from '../facets.js';
import type { Focus } from '../focus.js';
import { layoutFor, type GraphModel } from '../model.js';
import type { Drawn, Focused, ToDocGraphPanel } from '../protocol.js';

/**
 * The Doc-Graph panel's script, run inside the webview: it draws the model it is sent with Cytoscape.js (ADR-017 D2, reused by ADR-018
 * D1), applies the focus it is sent, and reports what it drew and what it shows. It holds no model logic: which nodes exist and what colour
 * each is is `graphModel`, what a filter keeps and a search highlights is `focusOf`, and what a detail holds is `detailOf`, all tested in
 * `test/`. What it reports is asserted through `typedblite.docGraph.state` in `e2e/suite.ts`. Pixels are not tested (ADR-017 D7).
 *
 * Everything it puts in the page is set as text, never as markup: a document's title and facets are the store's, not ours.
 */
declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const api = acquireVsCodeApi();
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const host = byId('graph');
const notices = byId('notices');
const legend = byId('legend');
const filters = byId('filters');
const detailPane = byId('detail');
const searchBox = byId<HTMLInputElement>('search');
const searchNotice = byId('search-notice');
const picker = byId<HTMLSelectElement>('graph-pick');

/** Cytoscape takes colours, not CSS variables, so the theme's are read when drawing. */
const themeColor = (variable: string, fallback: string): string => getComputedStyle(document.body).getPropertyValue(variable).trim() || fallback;

/** A element with text children only: nothing here is parsed as markup. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

let cy: cytoscape.Core | undefined;
let selection: Record<string, string[]> = {};

function paintChrome(model: GraphModel): void {
  // A store with one graph has nothing to choose; with several, the picker names each by its name and id (two may share a name).
  picker.replaceChildren(...model.graphs.map((graph) => el('option', { value: graph.graphId, textContent: `${graph.graphName} (${graph.graphId})`, selected: graph.graphId === model.graphId })));
  picker.hidden = model.graphs.length < 2;
  notices.replaceChildren(...model.notices.map((text) => el('p', { textContent: text })));
  notices.hidden = model.notices.length === 0;
  legend.replaceChildren(
    ...model.legend.map((entry) => {
      const swatch = el('span', { className: 'swatch' });
      swatch.style.background = entry.color;
      return el('span', { className: 'chip' }, swatch, `${entry.kind ?? 'no kind'} (${entry.count})`);
    }),
  );
  // The facets the nodes carry: a group for each name, a checkbox for each value, in the store's own words.
  selection = {};
  filters.hidden = model.facets.length === 0;
  filters.replaceChildren(
    ...model.facets.map((facet) =>
      el(
        'details',
        { open: facet.name === 'kind' || facet.name === 'status' },
        el('summary', { textContent: facet.name }),
        ...facet.values.map((value) => {
          const box = el('input', { type: 'checkbox' });
          box.addEventListener('change', () => {
            const chosen = new Set(selection[facet.name] ?? []);
            if (box.checked) chosen.add(value.value);
            else chosen.delete(value.value);
            if (chosen.size === 0) delete selection[facet.name];
            else selection[facet.name] = [...chosen];
            api.postMessage({ type: 'filter', selection: selection satisfies FilterSelection });
          });
          return el('label', {}, box, `${value.value} (${value.count})`);
        }),
      ),
    ),
  );
  searchBox.value = '';
  searchNotice.textContent = '';
  detailPane.hidden = true;
}

function draw(model: GraphModel): Drawn {
  cy?.destroy();
  cy = undefined;
  paintChrome(model);
  if (model.nodes.length === 0) {
    host.replaceChildren(el('p', { className: 'empty', textContent: model.notices[0] ?? 'There is nothing to draw.' }));
    return { nodes: 0, edges: 0, labelledEdges: 0, colors: {} };
  }
  host.replaceChildren();
  const text = themeColor('--vscode-foreground', '#cccccc');
  const line = themeColor('--vscode-panel-border', '#808080');
  const fill = themeColor('--vscode-editor-background', '#1e1e1e');
  const accent = themeColor('--vscode-focusBorder', '#007fd4');
  cy = cytoscape({
    container: host,
    elements: [
      ...model.nodes.map((node) => ({ data: { id: node.id, label: node.label, kind: node.kind ?? '', color: node.color, w: Math.max(56, Math.min(220, node.label.length * 7 + 24)) } })),
      ...model.edges.map((edge) => ({ data: { id: edge.id, source: edge.source, target: edge.target, label: edge.label ?? '' } })),
    ],
    style: [
      { selector: 'node', style: { label: 'data(label)', color: '#ffffff', 'font-size': 11, 'text-valign': 'center', 'text-halign': 'center', 'text-wrap': 'ellipsis', 'text-max-width': '200px', shape: 'round-rectangle', 'background-color': 'data(color)', 'border-width': 1, 'border-color': line, width: 'data(w)', height: 28 } },
      { selector: 'edge', style: { 'curve-style': 'bezier', 'line-color': line, 'target-arrow-color': line, 'target-arrow-shape': 'triangle', width: 1, label: 'data(label)', color: text, 'font-size': 9, 'text-rotation': 'autorotate', 'text-background-color': fill, 'text-background-opacity': 0.8 } },
      { selector: '.hidden', style: { display: 'none' } },
      { selector: '.match', style: { 'border-width': 4, 'border-color': accent } },
      { selector: 'node:selected', style: { 'border-width': 4, 'border-color': accent, 'overlay-opacity': 0.15 } },
    ],
    // A graph of hundreds of nodes is laid out once and not animated: the editor must stay responsive (feature invariant 3).
    layout:
      layoutFor(model.nodes.length) === 'cose'
        ? { name: 'cose', animate: false, randomize: false, nodeDimensionsIncludeLabels: true, numIter: model.nodes.length > 200 ? 300 : 1000 }
        : { name: 'breadthfirst', animate: false, directed: true, spacingFactor: 0.8 },
  });
  cy.on('tap', 'node', (event) => api.postMessage({ type: 'select', id: event.target.id() }));
  cy.on('tap', (event) => {
    if (event.target === cy) api.postMessage({ type: 'select', id: null });
  });
  const colors: Record<string, string> = {};
  for (const node of model.nodes) colors[node.kind ?? ''] = node.color;
  return { nodes: cy.nodes().length, edges: cy.edges().length, labelledEdges: cy.edges().filter((edge) => edge.data('label') !== '').length, colors };
}

/** Apply what the extension decided: hide what the filter hides, mark the matches, select one. The extension computed it; this only paints it. */
function applyFocus(focus: Focus): Focused {
  searchNotice.textContent = focus.notice ?? '';
  if (cy === undefined) return { visible: 0, highlighted: 0, selected: null };
  const shown = focus.visible === null ? undefined : new Set(focus.visible);
  const hits = new Set(focus.highlight);
  cy.batch(() => {
    cy!.nodes().forEach((node) => {
      node.toggleClass('hidden', shown !== undefined && !shown.has(node.id()));
      node.toggleClass('match', hits.has(node.id()));
    });
    cy!.nodes().unselect();
    if (focus.selected !== null) cy!.$id(focus.selected).select();
  });
  if (focus.selected !== null) cy.animate({ center: { eles: cy.$id(focus.selected) }, duration: 0 });
  return { visible: cy.nodes().filter((node) => !node.hasClass('hidden')).length, highlighted: cy.nodes('.match').length, selected: focus.selected };
}

function showDetail(detail: Detail | null): void {
  if (detail === null) {
    detailPane.hidden = true;
    detailPane.replaceChildren();
    return;
  }
  const neighbours = (title: string, list: Detail['outgoing']) =>
    list.length === 0
      ? []
      : [
          el('h4', { textContent: title }),
          el(
            'ul',
            {},
            ...list.map((other) => {
              const follow = el('button', { className: 'link', textContent: other.title });
              follow.addEventListener('click', () => api.postMessage({ type: 'select', id: other.id }));
              return el('li', {}, other.label === undefined ? '' : `${other.label} `, follow);
            }),
          ),
        ];
  const open = el('button', { textContent: 'Open file' });
  open.addEventListener('click', () => api.postMessage({ type: 'open', id: detail.id }));
  detailPane.replaceChildren(
    el('h3', { textContent: detail.title }),
    open,
    el('h4', { textContent: 'Facets' }),
    detail.facets.length === 0 ? el('p', { textContent: 'None.' }) : el('ul', {}, ...detail.facets.map((facet) => el('li', { textContent: `${facet.name}: ${facet.value}` }))),
    ...neighbours('Links to', detail.outgoing),
    ...neighbours('Linked from', detail.incoming),
  );
  detailPane.hidden = false;
}

window.addEventListener('message', (event: MessageEvent<ToDocGraphPanel>) => {
  const message = event.data;
  if (message.type === 'graph') api.postMessage({ type: 'drawn', drawn: draw(message.model) });
  else if (message.type === 'focus') api.postMessage({ type: 'focused', focused: applyFocus(message.focus) });
  else if (message.type === 'detail') showDetail(message.detail);
});

picker.addEventListener('change', () => api.postMessage({ type: 'choose', graphId: picker.value }));

const search = () => api.postMessage({ type: 'search', text: searchBox.value });
byId('search-go').addEventListener('click', search);
searchBox.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') search();
});
byId('search-clear').addEventListener('click', () => {
  searchBox.value = '';
  search();
});

api.postMessage({ type: 'ready' });
