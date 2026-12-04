/// <reference lib="dom" />
import { expansionChoices, renderDetail, renderResults, type GraphFocus, type ResultsModel, type ResultsView, type ThingDetail, type ToPanel } from '@typedblite/explorer';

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
let detail: ThingDetail | null = null;

function paint(): void {
  drawing?.destroy();
  drawing = undefined;
  if (model === undefined) return;
  root.innerHTML = renderResults(model, view);
  const host = document.getElementById('graph-host');
  if (view !== 'graph' || host === null || model.graph === undefined) return;
  const search = document.getElementById('graph-search') as HTMLInputElement;
  search.value = searchText;
  drawing = drawAnswer(host, model.graph, {
    select: (id) => {
      closeMenu();
      api.postMessage({ type: 'select', id });
    },
    context: (id, x, y) => openMenu(id, x, y),
    open: (id) => api.postMessage({ type: 'detail', id }),
  });
  drawing.focus(focus);
  paintDetail();
}

function paintDetail(): void {
  const aside = document.getElementById('detail');
  if (aside === null) return;
  aside.hidden = detail === null;
  aside.innerHTML = detail === null ? '' : renderDetail(detail);
  drawing?.resize();
}

/** What a node offers is `expansionChoices` (tested in libs/explorer); the labels are set as text, never as markup. */
function openMenu(id: string, x: number, y: number): void {
  closeMenu();
  const node = model?.graph?.nodes.find((candidate) => candidate.id === id);
  const body = document.querySelector('.graph-body');
  if (node === undefined || body === null) return;
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  const entries = [...expansionChoices(node).map((choice) => ({ label: choice.label, message: { type: 'expand', id, what: choice.what, scope: choice.scope } })), ...(node.kind === 'attribute' ? [] : [{ label: 'Show its detail', message: { type: 'detail', id } }])];
  if (entries.length === 0) return;
  for (const entry of entries) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = entry.label;
    button.addEventListener('click', () => {
      closeMenu();
      api.postMessage(entry.message);
    });
    menu.appendChild(button);
  }
  body.appendChild(menu);
}

function closeMenu(): void {
  document.querySelector('.menu')?.remove();
}

root.addEventListener('click', (event) => {
  if ((event.target as HTMLElement).closest('#export') !== null) return void api.postMessage({ type: 'export' });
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
    // An expansion or a detail changes the Log and not the graph, or adds to it: a graph that is the same is not redrawn, so the
    // user's zoom and place are kept.
    const same = view === 'graph' && JSON.stringify(message.model.graph) === JSON.stringify(model?.graph);
    model = message.model;
    if (same) return;
    focus = null;
    searchText = '';
    paint();
  } else if (message.type === 'view') {
    view = message.view;
    paint();
  } else if (message.type === 'png.request') {
    api.postMessage({ type: 'png', dataUrl: drawing?.png() ?? '' });
  } else if (message.type === 'detail') {
    detail = message.detail;
    paintDetail();
  } else {
    focus = message.focus;
    drawing?.focus(focus);
  }
});

api.postMessage({ type: 'ready' });
