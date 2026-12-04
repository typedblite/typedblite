import type { ThingDetail } from './detail.js';
import type { ResultsModel, ResultsView } from './results.js';

/** The characters HTML gives meaning to. A value from a store is data and must never become markup. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

const TABS: readonly [ResultsView, string][] = [['log', 'Log'], ['table', 'Table'], ['graph', 'Graph'], ['raw', 'Raw']];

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

/** The Graph tab: a search box, the counts, the element the webview draws into, and what an edge means. The webview does the drawing. */
function graphHtml(model: ResultsModel): string {
  const { graph } = model;
  if (graph === undefined) return '<p class="empty">This answer holds no things to draw.</p>';
  const hidden = graph.hiddenNodes > 0 ? `, ${graph.hiddenNodes} not drawn` : '';
  return (
    `<div class="graph-bar"><input id="graph-search" type="search" placeholder="Search by iid, value, type or label" aria-label="Search the graph">` +
    `<span class="graph-count">${graph.nodes.length} node(s), ${graph.edges.length} edge(s)${hidden}</span></div>` +
    '<div class="graph-body"><div id="graph-host"></div><aside id="detail" class="detail" hidden></aside></div>' +
    '<p class="legend">Rounded rectangle: entity. Diamond: relation. Ellipse: attribute. An edge is drawn only where a row of the answer states it; click a node to highlight what it is joined to; right-click it to load more, double-click it for its detail.</p>'
  );
}

/**
 * The results panel's body for one view, as HTML: tabs, then the Log, the Table, the Graph's frame or the Raw JSON. Pure, and every value from the store or
 * the engine is escaped, so a thing named `<script>` is text. The webview sets this as its `innerHTML` and carries no inline script.
 */
export function renderResults(model: ResultsModel, view: ResultsView): string {
  const tabs = TABS.map(([id, label]) => `<button type="button" class="tab${id === view ? ' active' : ''}" data-view="${id}">${label}</button>`).join('');
  const body =
    view === 'log'
      ? `<pre class="log state-${model.state}">${escapeHtml(model.log.join('\n'))}</pre>`
      : view === 'table'
        ? tableHtml(model)
        : view === 'graph'
          ? graphHtml(model)
          : `<pre class="raw">${escapeHtml(model.raw)}</pre>`;
  return `<nav class="tabs">${tabs}<button type="button" class="tab export" id="export">Export…</button></nav><section class="view view-${view}">${body}</section>`;
}

/** One thing's detail, as HTML: what it is, what it owns, the relations it plays in and, for a relation, its players. Escaped. */
export function renderDetail(detail: ThingDetail): string {
  const list = (items: readonly string[], empty: string): string => (items.length === 0 ? `<p class="empty">${empty}</p>` : `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`);
  const players = detail.kind === 'relation' ? `<h4>Players</h4>${list(detail.players.map((p) => `${p.role}: ${p.type} ${p.iid}`), 'No players.')}` : '';
  const more = detail.truncated ? '<p class="more">More exist than are listed (the row limit).</p>' : '';
  return (
    `<h3>${escapeHtml(detail.type)}</h3><p class="iid">${escapeHtml(detail.kind)} ${escapeHtml(detail.iid)}</p>` +
    `<h4>Attributes</h4>${list(detail.attributes.map((a) => `${a.type}: ${a.value}`), 'No attributes.')}` +
    `<h4>Plays in</h4>${list(detail.playsIn.map((r) => `${r.role} in ${r.relation} ${r.iid}`), 'Plays in no relation.')}` +
    `${players}${more}`
  );
}
