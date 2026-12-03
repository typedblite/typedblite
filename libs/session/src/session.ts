import {
  diagnosticOf,
  TypeDBLiteInterpreter,
  TypeDBLiteValue,
  type ExecutionReport,
  type JsonValue,
  type SqliteOpener,
  type TypeDBLiteSchemaSnapshot,
} from '@typedblite/runtime';

import { attachStepHook, StepRecorder, type Recording, type RecordingLimits } from '@typedblite/runtime/debug';

import { classifyStatement } from './classify.js';

/** The diagnostics of a run: its execution facts (ADR-004), and the diagnostic of a refusal. */
export type Diagnostics = ExecutionReport['diagnostics'];

/**
 * Why a session refused. A caller branches on this, never on message text.
 *
 * - `engine`: TypeQLite itself refused the statement. `message` is the engine's own.
 * - `no-schema`: a statement other than a `define` ran before any schema was applied.
 * - `locked`: another connection holds the file's write lock (SQLite arbitrates two sessions on one file).
 * - `closed`: the session was closed.
 * - `transaction`: a `begin` inside a transaction, or a `commit` or `rollback` with none open.
 */
export type RefusalReason = 'engine' | 'no-schema' | 'locked' | 'closed' | 'transaction';

/** One answer row, every cell rendered as the engine's own `toString()` of its concept or value. */
export type Row = Readonly<Record<string, string>>;

/**
 * One answer cell with its structure, for a client that draws or links what it was answered (the graph explorer, ADR-017 D4).
 * Asked for with `run(source, { structured: true })`; `rows` carries the same cells as strings either way.
 *
 * - `entity` and `relation`: the instance's own `type` and its `iid` as TypeQL writes it (`0x…`), which `$x iid 0x…` pins.
 * - `attribute`: its `type` and `value`. An attribute is identified by that pair (ADR-006), so it has no `iid` here.
 * - `value`: an expression's or a reducer's result, with its `valueType` and `value`.
 * - `type`: a schema type by its `label` (`person`, or a role as `employment:employee`).
 * - `text`: anything else the engine answered, as its `toString()`.
 */
export type Cell =
  | { readonly kind: 'entity' | 'relation'; readonly type: string; readonly iid: string }
  | { readonly kind: 'attribute'; readonly type: string; readonly value: string }
  | { readonly kind: 'value'; readonly valueType: string; readonly value: string }
  | { readonly kind: 'type'; readonly label: string }
  | { readonly kind: 'text'; readonly value: string };

/** One answer row with structured cells, by variable. */
export type CellRow = Readonly<Record<string, Cell>>;

/** What `run` can be asked for. Nothing is the default, and then the answer is exactly what it was before these existed. */
export interface RunOptions {
  /** Also answer `cells`, one `CellRow` for each of `rows`, in the same order. */
  readonly structured?: boolean;
}

/**
 * What a statement answered. Returned, never thrown: a session that dies on a typo is unusable.
 *
 * `rows` and `documents` are what a read or a write pipeline answers (`documents` when it ends in `fetch`).
 */
export type RunResult =
  | { readonly kind: 'rows'; readonly rows: readonly Row[]; readonly cells?: readonly CellRow[]; readonly documents?: readonly JsonValue[]; readonly diagnostics: Diagnostics }
  | {
      readonly kind: 'ok';
      readonly statement: 'define' | 'write';
      readonly rows: readonly Row[];
      readonly cells?: readonly CellRow[];
      readonly documents?: readonly JsonValue[];
      readonly diagnostics: Diagnostics;
    }
  | { readonly kind: 'refused'; readonly reason: RefusalReason; readonly message: string; readonly diagnostics: Diagnostics };

/**
 * What `Session.debug` answered: the statement's result, as `run` gives it, and what it did.
 * @internal
 */
export interface DebugResult {
  readonly result: RunResult;
  readonly recording: Recording;
}

/** What `begin`, `commit` and `rollback` answered. */
export type ControlResult =
  | { readonly kind: 'ok' }
  | { readonly kind: 'refused'; readonly reason: RefusalReason; readonly message: string };

/**
 * `auto`: each statement is a transaction of its own, and commits when it succeeds. `manual`: a `begin` is open,
 * statements join it, and nothing is permanent until `commit`.
 */
export type SessionMode = 'auto' | 'manual';

/** How a session opens its store. */
export interface SessionOptions {
  /** How long a write waits for another connection's lock before it is refused as `locked`. Default 5000. */
  readonly busyTimeoutMs?: number;
  /**
   * How the store is opened. The default is Node's `node:sqlite`; a browser passes the runtime's WASM opener
   * (`openWasmSqlite` from `@typedblite/runtime/wasm`), so the same session runs there, with the same classifier and the
   * same refusals.
   */
  readonly openDatabase?: SqliteOpener;
}

/** Thrown by the accessors that return data, when the session is closed. A run returns a refusal instead. */
export class SessionClosedError extends Error {
  /** Always says the session is closed. */
  constructor() {
    super('The session is closed.');
    this.name = 'SessionClosedError';
  }
}

const NO_SCHEMA = 'no schema has been applied — run a `define` block first';

/**
 * One open store with a lifetime: a location, a run, manual transactions, a restart and a close.
 *
 * Each session opens its own interpreter, so two sessions never share a store handle, even on one file. What two
 * sessions on one file may do is SQLite's to arbitrate: a writer waits for the other's lock and is then refused
 * as `locked`. The statement is run by the interpreter, and only by it.
 *
 * @privateRemarks
 * 🔴 A session owns its store (feature invariant 4), and nothing here writes SQL (invariant 1).
 */
export class Session {
  private interpreter: TypeDBLiteInterpreter | undefined;
  private transaction = false;

  /**
   * Opens a store and an interpreter over it.
   *
   * @param location `:memory:`, or the path of a SQLite file.
   * @param options How the store is opened.
   * @throws when the file cannot be opened.
   */
  constructor(
    readonly location: string = ':memory:',
    private readonly options: SessionOptions = {},
  ) {
    this.interpreter = this.open();
  }

  /** Whether the session has been closed, and so refuses every run. */
  get closed(): boolean {
    return this.interpreter === undefined;
  }

  /** `manual` while a transaction is open, `auto` otherwise. */
  get mode(): SessionMode {
    return this.transaction ? 'manual' : 'auto';
  }

  /** Whether a schema has been applied. Asked of the engine, so a reopened file already knows. */
  get hasSchema(): boolean {
    return this.interpreter?.hasSchema ?? false;
  }

  /** The schema applied to this store, as sorted lists. */
  schema(): TypeDBLiteSchemaSnapshot {
    return this.live().schemaSnapshot();
  }

  /** Run one statement. */
  async run(source: string, options: RunOptions = {}): Promise<RunResult> {
    const interpreter = this.interpreter;
    if (!interpreter) return refused('closed', 'The session is closed.');

    const kind = classifyStatement(source);
    if (kind === 'empty') return { kind: 'ok', statement: 'write', rows: [], diagnostics: [] };
    // 🔴 Without this, a statement run before any `define` fails with SQLite's own `no such table: thing` —
    // an internal leaking through as if it were a TypeQLite error.
    if (!interpreter.hasSchema && kind !== 'define') return refused('no-schema', NO_SCHEMA);

    const text = source.trim();
    try {
      if (kind === 'define') {
        const report = interpreter.define(text);
        return { kind: 'ok', statement: 'define', rows: [], diagnostics: report.diagnostics };
      }
      if (kind === 'read') {
        const answer = interpreter.query(text);
        return { kind: 'rows', rows: answer.rows.map(render), ...cellsOf(answer.rows, options), ...documentsOf(answer.documents), diagnostics: answer.diagnostics };
      }
      const report = interpreter.execute(text);
      return { kind: 'ok', statement: 'write', rows: report.rows.map(render), ...cellsOf(report.rows, options), ...documentsOf(report.documents), diagnostics: report.diagnostics };
    } catch (error) {
      return refusalOf(error);
    }
  }

  /**
   * Run one statement as `run` does, with a step recorder attached: its result, and a recording of what it did
   * (ADR-014 B1). A refusal is recorded with where it happened. Not part of the API: the engine host's
   * `session.debug` is its caller, and it changes when the debugger does.
   * @internal
   */
  async debug(source: string, limits?: Partial<RecordingLimits>): Promise<DebugResult> {
    const recorder = new StepRecorder(limits);
    const interpreter = this.interpreter;
    if (!interpreter) return { result: refused('closed', 'The session is closed.'), recording: recorder.finish() };
    attachStepHook(interpreter, recorder);
    let result: RunResult;
    try {
      result = await this.run(source);
    } finally {
      attachStepHook(interpreter, undefined);
    }
    if (result.kind === 'refused') {
      const diagnostic = result.diagnostics.at(-1);
      recorder.refused(result.message, diagnostic?.code === undefined ? undefined : String(diagnostic.code), diagnostic?.range);
    }
    return { result, recording: recorder.finish() };
  }

  /** Open a transaction. Statements join it until `commit` or `rollback`. */
  async begin(): Promise<ControlResult> {
    const interpreter = this.interpreter;
    if (!interpreter) return refused('closed', 'The session is closed.');
    if (this.transaction) return refused('transaction', 'A transaction is already open on this session.');
    try {
      interpreter.beginTransaction();
      this.transaction = true;
      return { kind: 'ok' };
    } catch (error) {
      return refusalOf(error);
    }
  }

  /**
   * Make the transaction's writes permanent. TypeDB's commit checks run here, and a commit that fails rolls the
   * whole transaction back and says why: the session is back in `auto` either way.
   */
  async commit(): Promise<ControlResult> {
    const interpreter = this.interpreter;
    if (!interpreter) return refused('closed', 'The session is closed.');
    if (!this.transaction) return refused('transaction', 'No transaction is open on this session.');
    try {
      interpreter.commitTransaction();
      return { kind: 'ok' };
    } catch (error) {
      return refusalOf(error);
    } finally {
      this.transaction = false;
    }
  }

  /** Discard the transaction's writes. */
  async rollback(): Promise<ControlResult> {
    const interpreter = this.interpreter;
    if (!interpreter) return refused('closed', 'The session is closed.');
    if (!this.transaction) return refused('transaction', 'No transaction is open on this session.');
    interpreter.rollbackTransaction();
    this.transaction = false;
    return { kind: 'ok' };
  }

  /**
   * Close the store and open it again from the same location, in `auto` mode. An open transaction is rolled back.
   * A `:memory:` store comes back empty, with no schema. A file comes back as it was last committed: the data is
   * the file, not the session.
   */
  async restart(): Promise<ControlResult> {
    if (!this.interpreter) return refused('closed', 'The session is closed.');
    this.release();
    try {
      this.interpreter = this.open();
      return { kind: 'ok' };
    } catch (error) {
      // The file could not be reopened (another connection holds it). The session is closed, and says so.
      return refusalOf(error);
    }
  }

  /** Release the store. Any transaction still open is rolled back. A closed session refuses every run. */
  async close(): Promise<void> {
    this.release();
  }

  private open(): TypeDBLiteInterpreter {
    return new TypeDBLiteInterpreter(this.location, this.options.busyTimeoutMs ?? 5000, this.options.openDatabase ? { openDatabase: this.options.openDatabase } : {});
  }

  private release(): void {
    const interpreter = this.interpreter;
    this.interpreter = undefined;
    if (!interpreter) return;
    if (this.transaction) interpreter.rollbackTransaction();
    this.transaction = false;
    interpreter.close();
  }

  private live(): TypeDBLiteInterpreter {
    if (!this.interpreter) throw new SessionClosedError();
    return this.interpreter;
  }
}

function refused(reason: RefusalReason, message: string): { kind: 'refused'; reason: RefusalReason; message: string; diagnostics: Diagnostics } {
  return { kind: 'refused', reason, message, diagnostics: [] };
}

/** The engine's own message, and its diagnostic when it attached one. A lock is named as one. */
function refusalOf(error: unknown): { kind: 'refused'; reason: RefusalReason; message: string; diagnostics: Diagnostics } {
  const message = error instanceof Error ? error.message : String(error);
  const diagnostic = diagnosticOf(error);
  const reason: RefusalReason = /database is locked|SQLITE_BUSY/i.test(message) ? 'locked' : 'engine';
  return { kind: 'refused', reason, message, diagnostics: diagnostic ? [diagnostic] : [] };
}

function documentsOf(documents: readonly JsonValue[] | undefined): { documents?: readonly JsonValue[] } {
  return documents === undefined ? {} : { documents };
}

/** The structured cells of a result, when they were asked for, and nothing at all when they were not. */
function cellsOf(rows: readonly Readonly<Record<string, unknown>>[], options: RunOptions): { cells?: readonly CellRow[] } {
  return options.structured === true ? { cells: rows.map(structure) } : {};
}

function structure(row: Readonly<Record<string, unknown>>): CellRow {
  const out: Record<string, Cell> = {};
  for (const [variable, value] of Object.entries(row)) out[variable] = cellOf(value);
  return out;
}

function cellOf(value: unknown): Cell {
  if (!(value instanceof TypeDBLiteValue)) return { kind: 'text', value: String(value) };
  if (value.isEntity()) return { kind: 'entity', type: value.type, iid: value.iidHex };
  if (value.isRelation()) return { kind: 'relation', type: value.type, iid: value.iidHex };
  if (value.isAttribute()) return { kind: 'attribute', type: value.type, value: value.asString() };
  if (value.isValue()) return { kind: 'value', valueType: value.type, value: value.asString() };
  if (value.isType()) return { kind: 'type', label: value.label };
  return { kind: 'text', value: value.toString() };
}

/** Result cells arrive as concepts; the shells want plain strings. `toString()` is the one rendering every kind has. */
function render(row: Readonly<Record<string, unknown>>): Row {
  const out: Record<string, string> = {};
  for (const [variable, value] of Object.entries(row)) out[variable] = String(value);
  return out;
}
