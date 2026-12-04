/// <reference lib="dom" />
import cytoscape from 'cytoscape';

import type { AnswerGraph, AnswerNodeKind, GraphFocus } from '@typedblite/explorer';

/**
 * The Graph view's drawing, inside the results panel's webview: Cytoscape.js (ADR-017 D2) with the shape conventions TypeDB users read
 * (an entity a rounded rectangle, a relation a diamond, an attribute an ellipse, a `links` edge labelled with its role). It holds no
 * graph logic: which nodes and edges there are is `answerGraph`, and what is highlighted is a `GraphFocus` the extension computed from
 * `neighbourhood` or `searchGraph` (both tested in libs/explorer). It reports a click and nothing else.
 */
const SHAPES: Record<AnswerNodeKind, cytoscape.Css.Node['shape']> = { entity: 'round-rectangle', relation: 'diamond', attribute: 'ellipse' };

/** Cytoscape takes colours, not CSS variables, so the theme's are read when drawing. */
const themeColor = (variable: string, fallback: string): string => getComputedStyle(document.body).getPropertyValue(variable).trim() || fallback;

/** Wide enough for a label at 11px: Cytoscape's own `width: label` is deprecated. */
const widthOf = (label: string): number => Math.max(48, label.length * 7 + 24);

export interface AnswerDrawing {
  focus(focus: GraphFocus | null): void;
  /** The host element changed size (the detail opened or closed): the canvas follows it. */
  resize(): void;
  /** The graph as a PNG data URL, as drawn. */
  png(): string;
  destroy(): void;
}

export interface AnswerHandlers {
  /** A node was clicked, or the background (`null`). */
  select(id: string | null): void;
  /** A node was right-clicked, at this place in the host element. */
  context(id: string, x: number, y: number): void;
  /** A node was double-clicked. */
  open(id: string): void;
}

export function drawAnswer(host: HTMLElement, graph: AnswerGraph, on: AnswerHandlers): AnswerDrawing {
  const text = themeColor('--vscode-foreground', '#cccccc');
  const line = themeColor('--vscode-panel-border', '#808080');
  const fill = themeColor('--vscode-editorWidget-background', '#252526');
  const accent = themeColor('--vscode-focusBorder', '#007fd4');
  const cy = cytoscape({
    container: host,
    elements: [
      ...graph.nodes.map((node) => {
        const label = node.kind === 'attribute' ? `${node.type}: ${node.label}` : node.label;
        return { data: { id: node.id, label, w: widthOf(label), kind: node.kind } };
      }),
      ...graph.edges.map((edge) => ({ data: { id: edge.id, source: edge.source, target: edge.target, kind: edge.kind, label: edge.label ?? '' } })),
    ],
    style: [
      { selector: 'node', style: { label: 'data(label)', color: text, 'font-size': 11, 'text-valign': 'center', 'text-halign': 'center', 'background-color': fill, 'border-width': 1, 'border-color': line, width: 'data(w)', height: 28, padding: '9px' } },
      ...(Object.keys(SHAPES) as AnswerNodeKind[]).map((kind) => ({ selector: `node[kind = "${kind}"]`, style: { shape: SHAPES[kind], ...(kind === 'relation' ? { 'border-color': accent, 'border-width': 2 } : {}) } })),
      { selector: 'edge', style: { 'curve-style': 'bezier', 'line-color': line, 'target-arrow-color': line, 'target-arrow-shape': 'triangle', width: 1, label: 'data(label)', color: text, 'font-size': 9, 'text-rotation': 'autorotate', 'text-background-color': fill, 'text-background-opacity': 0.8 } },
      { selector: 'edge[kind = "has"]', style: { 'line-style': 'dashed', 'target-arrow-shape': 'none' } },
      { selector: '.dim', style: { opacity: 0.2 } },
      { selector: 'node.hit', style: { 'border-color': accent, 'border-width': 3 } },
      { selector: 'edge.hit', style: { 'line-color': accent, 'target-arrow-color': accent, width: 2 } },
    ],
    layout: { name: 'cose', animate: false, randomize: false, nodeDimensionsIncludeLabels: true },
  });
  cy.on('tap', (event) => {
    if (event.target === cy) on.select(null);
    else if (event.target.isNode()) on.select(event.target.id() as string);
  });
  cy.on('cxttap', 'node', (event) => on.context(event.target.id() as string, event.renderedPosition.x, event.renderedPosition.y));
  cy.on('dbltap', 'node', (event) => on.open(event.target.id() as string));
  return {
    focus(focus) {
      cy.elements().removeClass('dim hit');
      if (focus === null || focus.nodes.length === 0) return;
      const nodes = new Set(focus.nodes);
      const edges = new Set(focus.edges);
      cy.nodes().forEach((node) => void node.addClass(nodes.has(node.id()) ? 'hit' : 'dim'));
      cy.edges().forEach((edge) => void edge.addClass(edges.has(edge.id()) ? 'hit' : 'dim'));
    },
    resize() {
      cy.resize();
      cy.fit(undefined, 30);
    },
    png: () => cy.png({ full: true, scale: 2, bg: fill }),
    destroy: () => cy.destroy(),
  };
}
