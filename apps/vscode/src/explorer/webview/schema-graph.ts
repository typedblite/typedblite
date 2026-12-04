/// <reference lib="dom" />
import cytoscape from 'cytoscape';

import type { SchemaGraph, SchemaNodeKind, ToSchemaPanel } from '@typedblite/explorer';

/**
 * The schema graph panel's script, run inside the webview: it draws the graph it is sent with Cytoscape.js (ADR-017 D2) and says when
 * it is ready for one. It holds no schema logic: which nodes and edges exist is `schemaGraph` (tested in libs/explorer), and what is
 * sent is asserted through `typedblite.explorer.state` in `e2e/suite.ts`. Pixels are not tested (ADR-017 D7).
 */
declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const api = acquireVsCodeApi();
const host = document.getElementById('graph')!;
const banner = document.getElementById('banner')!;

/** Cytoscape takes colours, not CSS variables, so the theme's are read when drawing. */
const themeColor = (variable: string, fallback: string): string => getComputedStyle(document.body).getPropertyValue(variable).trim() || fallback;

const SHAPES: Record<SchemaNodeKind, cytoscape.Css.Node['shape']> = { entity: 'round-rectangle', relation: 'diamond', attribute: 'ellipse', role: 'tag' };

let cy: cytoscape.Core | undefined;

function draw(graph: SchemaGraph): void {
  cy?.destroy();
  if (graph.nodes.length === 0) {
    host.innerHTML = '<p class="empty">The schema is empty.</p>';
    cy = undefined;
    return;
  }
  host.innerHTML = '';
  const text = themeColor('--vscode-foreground', '#cccccc');
  const line = themeColor('--vscode-panel-border', '#808080');
  const fill = themeColor('--vscode-editorWidget-background', '#252526');
  const accent = themeColor('--vscode-focusBorder', '#007fd4');
  cy = cytoscape({
    container: host,
    elements: [
      ...graph.nodes.map((node) => {
        const label = node.valueType === undefined ? node.label : `${node.label}: ${node.valueType}`;
        return { data: { id: node.id, label, w: Math.max(48, label.length * 7 + 24), kind: node.kind } };
      }),
      ...graph.edges.map((edge) => ({ data: { id: edge.id, source: edge.source, target: edge.target, kind: edge.kind, label: edge.annotations.length > 0 ? `${edge.kind} ${edge.annotations.join(' ')}` : edge.kind } })),
    ],
    style: [
      { selector: 'node', style: { label: 'data(label)', color: text, 'font-size': 11, 'text-valign': 'center', 'text-halign': 'center', 'background-color': fill, 'border-width': 1, 'border-color': line, width: 'data(w)', height: 28, padding: '8px' } },
      ...(Object.keys(SHAPES) as SchemaNodeKind[]).map((kind) => ({ selector: `node[kind = "${kind}"]`, style: { shape: SHAPES[kind], ...(kind === 'relation' ? { 'border-color': accent, 'border-width': 2 } : {}) } })),
      { selector: 'node[kind = "role"]', style: { 'font-size': 9, padding: '4px' } },
      { selector: 'edge', style: { 'curve-style': 'bezier', 'line-color': line, 'target-arrow-color': line, 'target-arrow-shape': 'triangle', width: 1, label: 'data(label)', color: text, 'font-size': 9, 'text-rotation': 'autorotate', 'text-background-color': fill, 'text-background-opacity': 0.8 } },
      { selector: 'edge[kind = "sub"]', style: { 'target-arrow-shape': 'triangle-backcurve', 'line-color': accent, 'target-arrow-color': accent } },
      { selector: 'edge[kind = "plays"]', style: { 'line-style': 'dashed' } },
    ],
    layout: { name: 'cose', animate: false, randomize: false, nodeDimensionsIncludeLabels: true },
  });
}

window.addEventListener('message', (event: MessageEvent<ToSchemaPanel>) => {
  const message = event.data;
  if (message.type !== 'schema') return;
  banner.hidden = !message.stale;
  draw(message.graph);
});

api.postMessage({ type: 'ready' });
