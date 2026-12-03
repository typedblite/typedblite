/// <reference lib="dom" />
import { renderResults, type GraphFocus, type ResultsModel, type ResultsView, type ToPanel } from '@typedblite/explorer';

import { drawAnswer, type AnswerDrawing } from './answer-draw.js';

/**
 * The results panel's script, run inside the webview. It renders what it is sent and posts what the user did: the tab chosen, a node
 * clicked, text searched. It holds no logic of its own (`renderResults` and the graph's functions are tested in `libs/explorer`, and
 * the messages in `apps/vscode/e2e`); what the Graph highlights comes back from the extension as a `focus`.
 */
declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const api = acquireVsCodeApi();
const root = document.getElementById('root')!;
let model: ResultsModel | undefined;
let view: ResultsView = 'log';
let focus: GraphFocus | null = null;
let drawing: AnswerDrawing | undefined;
let searchText = '';

function paint(): void {
  drawing?.destroy();
  drawing = undefined;
  if (model === undefined) return;
  root.innerHTML = renderResults(model, view);
  const host = document.getElementById('graph-host');
  if (view !== 'graph' || host === null || model.graph === undefined) return;
  const search = document.getElementById('graph-search') as HTMLInputElement;
  search.value = searchText;
  drawing = drawAnswer(host, model.graph, (id) => api.postMessage({ type: 'select', id }));
  drawing.focus(focus);
}

root.addEventListener('click', (event) => {
  const tab = (event.target as HTMLElement).closest<HTMLElement>('[data-view]');
  if (tab === null) return;
  view = tab.dataset['view'] as ResultsView;
  api.postMessage({ type: 'view', view });
  paint();
});

root.addEventListener('input', (event) => {
  const target = event.target as HTMLElement;
  if (target.id !== 'graph-search') return;
  searchText = (target as HTMLInputElement).value;
  api.postMessage({ type: 'search', text: searchText });
});

window.addEventListener('message', (event: MessageEvent<ToPanel>) => {
  const message = event.data;
  if (message.type === 'results') {
    model = message.model;
    focus = null;
    searchText = '';
    paint();
  } else if (message.type === 'view') {
    view = message.view;
    paint();
  } else {
    focus = message.focus;
    drawing?.focus(focus);
  }
});

api.postMessage({ type: 'ready' });
