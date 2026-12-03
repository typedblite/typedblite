/**
 * The statements run from the explorer this session, newest first, so one can be found and run again. In memory only: history is
 * not kept after the window closes (Studio's own history is the same), and saved queries are for keeping (`SavedQueries`). Pure.
 *
 * An expansion is not an entry: it is a query the explorer built from a click, and the Log already shows it. What the user ran, or
 * browsed, is.
 */
export interface HistoryEntry {
  readonly statement: string;
  /** When it ran, as milliseconds since the epoch. */
  readonly at: number;
  readonly state: 'rows' | 'ok' | 'refused';
  /** How many rows it answered, when it answered rows. */
  readonly rows?: number;
}

/** The most statements remembered. Older ones fall off: a session that runs thousands must not grow without bound. */
export const HISTORY_LIMIT = 100;

export class History {
  private list: HistoryEntry[] = [];

  constructor(private readonly limit: number = HISTORY_LIMIT) {}

  /** Newest first. */
  get entries(): readonly HistoryEntry[] {
    return this.list;
  }

  /** Records a run. A statement run again moves to the front, with its newest outcome, and does not appear twice. */
  add(entry: HistoryEntry): void {
    const statement = entry.statement.trim();
    if (statement === '') return;
    this.list = [{ ...entry, statement }, ...this.list.filter((existing) => existing.statement !== statement)].slice(0, this.limit);
  }

  clear(): void {
    this.list = [];
  }
}
