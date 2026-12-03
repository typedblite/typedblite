/// <reference lib="dom" />
import { renderResults, type ResultsModel, type ResultsView, type ToPanel } from '@typedblite/explorer';

/**
 * The results panel's script, run inside the webview. It renders what it is sent and posts which tab the user chose; it holds no
 * logic of its own (`renderResults` is tested in `libs/explorer`, and the messages in `apps/vscode/e2e`).
 */
declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const api = acquireVsCodeApi();
const root = document.getElementById('root')!;
let model: ResultsModel | undefined;
let view: ResultsView = 'log';

function paint(): void {
  if (model !== undefined) root.innerHTML = renderResults(model, view);
}

root.addEventListener('click', (event) => {
  const tab = (event.target as HTMLElement).closest<HTMLElement>('[data-view]');
  if (tab === null) return;
  view = tab.dataset['view'] as ResultsView;
  api.postMessage({ type: 'view', view });
  paint();
});

window.addEventListener('message', (event: MessageEvent<ToPanel>) => {
  const message = event.data;
  if (message.type === 'results') model = message.model;
  else view = message.view;
  paint();
});

api.postMessage({ type: 'ready' });
