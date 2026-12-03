import type { ResultsModel, ResultsView } from './results.js';

/** The characters HTML gives meaning to. A value from a store is data and must never become markup. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

const TABS: readonly [ResultsView, string][] = [['log', 'Log'], ['table', 'Table'], ['raw', 'Raw']];

function tableHtml(model: ResultsModel): string {
  const { table } = model;
  if (table === undefined) return '<p class="empty">Nothing to show as a table.</p>';
  const head = table.columns.map((column) => `<th>${escapeHtml(column)}</th>`).join('');
  const body = table.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('');
  const rows = table.columns.length === 0 ? '' : `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  const documents = table.documents.map((document) => `<pre class="document">${escapeHtml(document)}</pre>`).join('');
  const more = table.hidden > 0 ? `<p class="more">${table.hidden} more row(s) not shown (${table.total} in all).</p>` : '';
  return `${rows}${more}${documents}`;
}

/**
 * The results panel's body for one view, as HTML: tabs, then the Log, the Table or the Raw JSON. Pure, and every value from the store or
 * the engine is escaped, so a thing named `<script>` is text. The webview sets this as its `innerHTML` and carries no inline script.
 */
export function renderResults(model: ResultsModel, view: ResultsView): string {
  const tabs = TABS.map(([id, label]) => `<button type="button" class="tab${id === view ? ' active' : ''}" data-view="${id}">${label}</button>`).join('');
  const body =
    view === 'log'
      ? `<pre class="log state-${model.state}">${escapeHtml(model.log.join('\n'))}</pre>`
      : view === 'table'
        ? tableHtml(model)
        : `<pre class="raw">${escapeHtml(model.raw)}</pre>`;
  return `<nav class="tabs">${tabs}</nav><section class="view view-${view}">${body}</section>`;
}
