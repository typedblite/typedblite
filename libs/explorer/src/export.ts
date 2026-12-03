import type { AnswerGraph } from './answer-graph.js';
import type { TableModel } from './results.js';

/**
 * What leaves the explorer: the Table as CSV or JSON, the graph as JSON, and the graph's PNG once the panel has drawn it. Pure: it
 * makes the text, and the extension decides where it goes (a file the user chose, or the clipboard). Nothing leaves the machine.
 *
 * The Table holds the rows the Table shows (at most the row limit): an export is what is on screen, and says how many it left out.
 * Values are written as the store holds them: a cell that begins with `=` is not altered, so a spreadsheet that evaluates formulas
 * would evaluate it. Documented in the README.
 */

export type ExportFormat = 'csv' | 'json' | 'graph' | 'png';

const field = (text: string): string => (/[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

/** RFC 4180: a header row, then a row for each answer, CRLF between them, a field quoted when it holds a quote, comma or newline. */
export function tableToCsv(table: TableModel): string {
  if (table.columns.length === 0) return '';
  return [table.columns, ...table.rows].map((row) => row.map(field).join(',')).join('\r\n') + '\r\n';
}

/** An array with an object for each row, keyed by column; a `fetch`'s documents, when that is all there is, as an array of them. */
export function tableToJson(table: TableModel): string {
  if (table.columns.length === 0) return `${JSON.stringify(table.documents.map((document) => JSON.parse(document) as unknown), null, 2)}\n`;
  const rows = table.rows.map((row) => Object.fromEntries(table.columns.map((column, index) => [column, row[index] ?? ''])));
  return `${JSON.stringify(rows, null, 2)}\n`;
}

/** The graph as the explorer holds it: nodes, edges, and how many nodes were not drawn. */
export function graphToJson(graph: AnswerGraph): string {
  return `${JSON.stringify({ nodes: graph.nodes, edges: graph.edges, hiddenNodes: graph.hiddenNodes }, null, 2)}\n`;
}

/** The most bytes of PNG written: a webview is outside the extension's trust, and a data URL is as big as it says it is. */
export const MAX_PNG_CHARACTERS = 20_000_000;
const PNG_PREFIX = 'data:image/png;base64,';

/** The base64 payload of a PNG data URL, or `undefined` for anything else (another type, a script, a payload too large or not base64). */
export function pngPayload(dataUrl: unknown): string | undefined {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(PNG_PREFIX) || dataUrl.length > MAX_PNG_CHARACTERS) return undefined;
  const payload = dataUrl.slice(PNG_PREFIX.length);
  return payload !== '' && /^[A-Za-z0-9+/]+={0,2}$/.test(payload) ? payload : undefined;
}

const EXTENSION: Record<ExportFormat, string> = { csv: 'csv', json: 'json', graph: 'json', png: 'png' };

/** A name for the file, from the date: `typedblite-results-2026-12-03.csv`, `typedblite-graph-2026-12-03.png`. */
export function exportFilename(format: ExportFormat, date: Date): string {
  const kind = format === 'graph' || format === 'png' ? 'graph' : 'results';
  return `typedblite-${kind}-${date.toISOString().slice(0, 10)}.${EXTENSION[format]}`;
}
