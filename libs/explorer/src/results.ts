import { answerGraph, type AnswerGraph } from './answer-graph.js';
import type { Cell, CellRow, Diagnostic, RunResult } from './host-types.js';

/** Studio's default row limit. The Table shows this many rows and says how many it did not. */
export const DEFAULT_ROW_LIMIT = 100;

/** The views a run's answer has. */
export type ResultsView = 'log' | 'table' | 'graph' | 'raw';

/** What the Table shows. `hidden` rows were answered and are not in `rows`: a bound is reported, never silent (invariant 4). */
export interface TableModel {
  /**
   * In the order the host answered them. The engine answers a row's variables in its own binding order, which is not always the
   * order of the `select` (`select $e, $r, $x` came back `x, r, e`), and reading the `select` here would be defining TypeQLite in the
   * extension. Recorded in Phase 02's summary.
   */
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  /** A `fetch`'s documents, as JSON text, one for each. */
  readonly documents: readonly string[];
  readonly total: number;
  readonly hidden: number;
}

/** A run's answer as the panel shows it. A refusal is a state of its own, shown, never thrown. */
export interface ResultsModel {
  readonly state: 'rows' | 'ok' | 'refused';
  /** The statement that was run, as typed. */
  readonly statement: string;
  /** The Log view: the statement, then what the engine said about the run, then a refusal's reason. */
  readonly log: readonly string[];
  /** The Table view. Absent for a refusal and for a statement that answers nothing to tabulate. */
  readonly table?: TableModel;
  /** The Graph view: the things the answer holds. Absent when it holds none (a count, a fetch, a refusal). */
  readonly graph?: AnswerGraph;
  /** The Raw view: the host's answer, as JSON. */
  readonly raw: string;
}

export interface ResultsOptions {
  readonly rowLimit?: number;
  /** The most nodes the Graph view draws (default 500). */
  readonly nodeLimit?: number;
}

/** What one cell reads as in the Table. A thing is its type and iid, an attribute is its value, a type is its label. */
export function cellText(cell: Cell): string {
  switch (cell.kind) {
    case 'entity':
    case 'relation':
      return `${cell.type} ${cell.iid}`;
    case 'attribute':
    case 'value':
    case 'text':
      return cell.value;
    case 'type':
      return cell.label;
  }
}

const factOf = (diagnostic: Diagnostic): string => diagnostic.message;

/** Every variable that appears in any row, in the order each first appears in the host's answer. */
function columnsOf(rows: readonly Readonly<Record<string, unknown>>[]): string[] {
  const seen = new Set<string>();
  for (const row of rows) for (const variable of Object.keys(row)) seen.add(variable);
  return [...seen];
}

function tableOf(result: Extract<RunResult, { rows: unknown }>, limit: number): TableModel | undefined {
  const documents = (result.documents ?? []).map((document) => JSON.stringify(document, null, 2));
  if (result.rows.length === 0 && documents.length === 0) return undefined;
  const structured: readonly CellRow[] | undefined = result.cells !== undefined && result.cells.length === result.rows.length ? result.cells : undefined;
  const columns = columnsOf(structured ?? result.rows);
  const text = (index: number, variable: string): string => {
    const cell = structured?.[index]?.[variable];
    if (cell !== undefined) return cellText(cell);
    return result.rows[index]?.[variable] ?? '';
  };
  const shown = Math.min(result.rows.length, limit);
  return {
    columns,
    rows: Array.from({ length: shown }, (_, index) => columns.map((variable) => text(index, variable))),
    documents,
    total: result.rows.length,
    hidden: result.rows.length - shown,
  };
}

/**
 * A run's answer as the panel shows it: the Log lines, the Table, and the Raw JSON. Pure: the same answer gives the same model, and a
 * refusal is a state, so a typo in a statement is a panel with its reason and not an exception.
 */
export function resultsOf(statement: string, result: RunResult, options: ResultsOptions = {}): ResultsModel {
  const limit = options.rowLimit ?? DEFAULT_ROW_LIMIT;
  const raw = JSON.stringify(result, null, 2);
  const facts = result.diagnostics.map(factOf);
  if (result.kind === 'refused') {
    return { state: 'refused', statement, log: [statement, ...facts, `Refused (${result.reason}): ${result.message}`], raw };
  }
  const table = tableOf(result, limit);
  const more = table !== undefined && table.hidden > 0 ? [`${table.hidden} more row(s) not shown: the Table shows ${limit}.`] : [];
  const graph = result.cells === undefined ? undefined : answerGraph(result.cells, options.nodeLimit === undefined ? {} : { nodeLimit: options.nodeLimit });
  const hidden = graph !== undefined && graph.hiddenNodes > 0 ? [`${graph.hiddenNodes} node(s) not drawn: the Graph shows ${graph.nodes.length}.`] : [];
  return {
    state: result.kind,
    statement,
    log: [statement, ...facts, ...more, ...hidden],
    ...(table === undefined ? {} : { table }),
    ...(graph === undefined || graph.nodes.length === 0 ? {} : { graph }),
    raw,
  };
}
