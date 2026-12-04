/// <reference lib="dom" />
import cytoscape from 'cytoscape';

import type { GraphModel } from '../model.js';
import type { Drawn, ToDocGraphPanel } from '../protocol.js';

/**
 * The Doc-Graph panel's script, run inside the webview: it draws the model it is sent with Cytoscape.js (ADR-017 D2, reused by ADR-018
 * D1), says when it is ready for one, and reports what it drew. It holds no model logic: which nodes and edges exist and what colour
 * each is, is `graphModel` (tested in `test/doc-graph-model.test.ts`), and what it reports is asserted through
 * `typedblite.docGraph.state` in `e2e/suite.ts`. Pixels are not tested (ADR-017 D7).
 *
 * Everything it puts in the page is set as text, never as markup: a document's title is the store's, not ours.
 */
declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const api = acquireVsCodeApi();
const host = document.getElementById('graph')!;
const notices = document.getElementById('notices')!;
const legend = document.getElementById('legend')!;

/** Cytoscape takes colours, not CSS variables, so the theme's are read when drawing. */
const themeColor = (variable: string, fallback: string): string => getComputedStyle(document.body).getPropertyValue(variable).trim() || fallback;

let cy: cytoscape.Core | undefined;

function paintChrome(model: GraphModel): void {
  notices.replaceChildren(...model.notices.map((text) => Object.assign(document.createElement('p'), { textContent: text })));
  notices.hidden = model.notices.length === 0;
  legend.replaceChildren(
    ...model.legend.map((entry) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.style.background = entry.color;
      chip.append(swatch, document.createTextNode(`${entry.kind ?? 'no kind'} (${entry.count})`));
      return chip;
    }),
  );
}

function draw(model: GraphModel): Drawn {
  cy?.destroy();
  cy = undefined;
  paintChrome(model);
  if (model.nodes.length === 0) {
    host.replaceChildren(Object.assign(document.createElement('p'), { className: 'empty', textContent: model.notices[0] ?? 'There is nothing to draw.' }));
    return { nodes: 0, edges: 0, labelledEdges: 0, colors: {} };
  }
  host.replaceChildren();
  const text = themeColor('--vscode-foreground', '#cccccc');
  const line = themeColor('--vscode-panel-border', '#808080');
  const fill = themeColor('--vscode-editor-background', '#1e1e1e');
  cy = cytoscape({
    container: host,
    elements: [
      ...model.nodes.map((node) => ({ data: { id: node.id, label: node.label, kind: node.kind ?? '', color: node.color, w: Math.max(56, Math.min(220, node.label.length * 7 + 24)) } })),
      ...model.edges.map((edge) => ({ data: { id: edge.id, source: edge.source, target: edge.target, label: edge.label ?? '' } })),
    ],
    style: [
      { selector: 'node', style: { label: 'data(label)', color: '#ffffff', 'font-size': 11, 'text-valign': 'center', 'text-halign': 'center', 'text-wrap': 'ellipsis', 'text-max-width': '200px', shape: 'round-rectangle', 'background-color': 'data(color)', 'border-width': 1, 'border-color': line, width: 'data(w)', height: 28 } },
      { selector: 'edge', style: { 'curve-style': 'bezier', 'line-color': line, 'target-arrow-color': line, 'target-arrow-shape': 'triangle', width: 1, label: 'data(label)', color: text, 'font-size': 9, 'text-rotation': 'autorotate', 'text-background-color': fill, 'text-background-opacity': 0.8 } },
    ],
    // A graph of hundreds of nodes is laid out once and not animated: the editor must stay responsive (feature invariant 3).
    layout: { name: 'cose', animate: false, randomize: false, nodeDimensionsIncludeLabels: true, numIter: model.nodes.length > 200 ? 300 : 1000 },
  });
  const colors: Record<string, string> = {};
  for (const node of model.nodes) colors[node.kind ?? ''] = node.color;
  return { nodes: cy.nodes().length, edges: cy.edges().length, labelledEdges: cy.edges().filter((edge) => edge.data('label') !== '').length, colors };
}

window.addEventListener('message', (event: MessageEvent<ToDocGraphPanel>) => {
  const message = event.data;
  if (message.type !== 'graph') return;
  api.postMessage({ type: 'drawn', drawn: draw(message.model) });
});

api.postMessage({ type: 'ready' });
