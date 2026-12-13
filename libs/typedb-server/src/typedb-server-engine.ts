import { AsyncLocalStorage } from 'node:async_hooks';

import type { EmbeddedDatabase } from '@typedblite/node-host';
import { DiagnosticCode, WHOLE_DOCUMENT, attachDiagnostic, type ExecutionReport } from '@typedblite/runtime';

import {
  addressForMessages,
  httpClient,
  type TypeDbAnswer,
  type TypeDbClient,
  type TypeDbConcept,
  type TypeDbFailure,
  type TypeDbResult,
  type TypeDbTransactionKind,
} from './typedb-client.js';
import { TypeDBServerCell } from './typedb-server-cell.js';
import { IntegerOutOfRangeError } from './value-text.js';

type Diagnostic = ExecutionReport['diagnostics'][number];

const OVER: unique symbol = Symbol('TypeDBServerEngine.over');

/** Every diagnostic this adapter reports is marked as TypeDB's (ADR-019 D5). */
const SOURCE = 'typedb';

/**
 * The adapter's own refusals, beside TypeDB's `typedb.<code>`.
 *
 * @privateRemarks
 * 🔴 Not in the runtime's `DiagnosticCode`: they are about reaching a server, which the runtime never does.
 */
export const TypeDBServerDiagnosticCode = {
  /** The database is not on the server, and `createDatabase` is `'never'` (ADR-019 D4). */
  databaseMissing: 'typedb.database-missing',
  /** The server cut the answer short (ADR-019 D10). */
  answerTruncated: 'typedb.answer-truncated',
  /** An integer the adapter could not hold exactly. */
  integerOutOfRange: 'typedb.integer-out-of-range',
  /** A call on an engine that was closed. */
  closed: 'typedb.closed',
  /** A TypeDB `warning` on an answer that was not cut short. */
  warning: 'typedb.warning',
  /**
   * A statement in the transaction was refused, which closes the transaction on the server, so nothing in it is
   * committed and it can run nothing more.
   */
  transactionFailed: 'typedb.transaction-failed',
  /** The server no longer has the transaction open, with no refusal before it: it ran past its timeout. */
  transactionExpired: 'typedb.transaction-expired',
  /** A transaction asked for from inside another on the same engine. */
  nestedTransaction: 'typedb.nested-transaction',
  /** A `define` asked for from inside a transaction, where a schema transaction would wait on it forever. */
  defineInTransaction: 'typedb.define-in-transaction',
} as const;

/**
 * Passed as `answerCountLimit` on every query (ADR-019 D10).
 *
 * @privateRemarks
 * 🔴 `null` does **not** lift TypeDB's 10,000-row default (measured on 3.10.4 in Phase 01); a number does, and this
 * one was measured to.
 */
export const ANSWER_COUNT_LIMIT = Number.MAX_SAFE_INTEGER;

/** How to reach a TypeDB server, and which database to use. */
export interface TypeDBServerConnectOptions {
  /** The server's HTTP address, as `http://host:8000`. */
  readonly address: string;
  /** The database to use. */
  readonly database: string;
  /** The user to sign in as. */
  readonly username: string;
  /** That user's password. It never appears in a message. */
  readonly password: string;
  /**
   * What to do when the database is not on the server: `'never'` (the default) refuses, and `'if-missing'` creates it.
   *
   * @privateRemarks
   * 🔴 The default differs from a local store on purpose (ADR-019 D4): a server is shared, and a mistyped name that
   * quietly made an empty database would answer every read with no rows, which looks like success.
   */
  readonly createDatabase?: 'if-missing' | 'never';
  /**
   * How long a transaction may stay open, in milliseconds, passed to TypeDB as `transactionTimeoutMillis`. Omitted,
   * TypeDB's own default applies (five minutes). Work that outlives it fails with `typedb.transaction-expired` and
   * nothing it wrote is kept.
   */
  readonly transactionTimeoutMs?: number;
  /**
   * How long one request to the server may take, in milliseconds, before the call fails with `typedb.timeout`.
   * Default five minutes. A request that times out inside a transaction ends it, as any refusal does.
   */
  readonly requestTimeoutMs?: number;
}

/** A row of a TypeDB server's answer: one cell per variable that was bound. */
export type TypeDBServerRow = Readonly<Record<string, TypeDBServerCell>>;

/** What `execute` and `query` answer: rows, or a `fetch`'s documents, and the facts of the run. */
export interface TypeDBServerAnswer extends ExecutionReport {
  /** The answer's rows, in the order the server gave them; none for a `fetch`. */
  readonly rows: readonly TypeDBServerRow[];
  /** A `fetch`'s documents, as TypeDB gave them. */
  readonly documents?: readonly unknown[];
}

/**
 * The engine port, `EmbeddedDatabase`, over a TypeDB 3.x server reached through its HTTP API (ADR-019). Give it to
 * `TypeDBLiteDatabase.open({ name, engine })`, or to `openSchemaDatabase`, in place of the local engine.
 *
 * Outside a transaction each call is one query in a transaction of its own, committed in the same call, so a
 * constraint TypeDB checks at commit is that call's error. Inside `transaction(work)`, every `execute` and `query`
 * the work makes runs in one TypeDB write transaction, committed when the work resolves.
 *
 * One engine runs one write at a time: a `define`, an `execute` outside a transaction, and a `transaction` each wait
 * for the write before them to end. Reads do not wait.
 *
 * @privateRemarks
 * 🔴 **Writes are serialized within the engine because TypeDB's snapshot isolation does not stop two writers
 * inserting the same `@key`** (measured on 3.10.4 in Phase 01: both commit). TypeDBLite never meets the race, since its
 * writes run one at a time, so the engine does the same, and the second writer now sees the first's key and is
 * refused at commit. That holds within one process; two processes on one database can still race, which is why the
 * guide says one writer per database (ADR-019, Amendment: Phase 03). A call the work itself makes runs in its
 * transaction and never waits, or the work would wait on itself.
 */
export class TypeDBServerEngine implements EmbeddedDatabase {
  private closed = false;

  /**
   * The transaction the current async context is inside, if any.
   *
   * @privateRemarks
   * 🔴 **Keyed by async context, not held in a field.** A field would put every call made while a transaction is
   * open into it, including a call from a second handle on this engine that has nothing to do with the work. Only
   * what the work itself calls belongs to its transaction; anything else is a one-shot query of its own, as it
   * would be with no transaction open.
   */
  private readonly current = new AsyncLocalStorage<OpenTransaction>();

  /** Every transaction not yet ended, so `close` can close them. */
  private readonly unfinished = new Set<OpenTransaction>();

  /** The write that runs last, settled or not: the next write waits for it. Never rejects. */
  private lastWrite: Promise<void> = Promise.resolve();

  private constructor(
    private readonly client: TypeDbClient,
    /** The database on the server this engine reads and writes. */
    public readonly database: string,
    private readonly transactionTimeoutMs: number | undefined,
  ) {}

  /**
   * Sign in, check the database, and create it only when told to.
   *
   * @throws when the server cannot be reached or refuses the sign-in, and when the database is missing and
   * `createDatabase` is not `'if-missing'`.
   */
  static async connect(options: TypeDBServerConnectOptions): Promise<TypeDBServerEngine> {
    return connectWith(httpClient(options), options);
  }

  /**
   * Shared by `connect` and the specs, which give a stub client; keyed by a symbol so it is not public.
   *
   * @internal
   */
  static async [OVER](client: TypeDbClient, options: TypeDBServerConnectOptions): Promise<TypeDBServerEngine> {
    unwrap(await client.version());
    const exists = unwrap(await client.databaseExists(options.database));
    if (!exists) {
      if ((options.createDatabase ?? 'never') !== 'if-missing') {
        const message =
          `The TypeDB server at ${addressForMessages(options.address)} has no database '${options.database}', ` +
          "and it was not created: pass createDatabase: 'if-missing' to create it.";
        throw refusal(message, TypeDBServerDiagnosticCode.databaseMissing);
      }
      unwrap(await client.createDatabase(options.database));
    }
    return new TypeDBServerEngine(client, options.database, options.transactionTimeoutMs);
  }

  /**
   * Apply a `define` block, in a schema transaction of its own.
   *
   * @throws inside a transaction on this engine (`typedb.define-in-transaction`): TypeDB's schema transaction waits
   * for every write transaction to end, the caller's own included.
   */
  async define(schema: string): Promise<ExecutionReport> {
    if (this.inside()) {
      throw refusal(
        `A define cannot run inside a transaction on the TypeDB server engine for '${this.database}': ` +
          'a schema transaction waits for every write transaction to end, this one included.',
        TypeDBServerDiagnosticCode.defineInTransaction,
      );
    }
    const answer = await this.inTurn(() => this.run('schema', schema));
    return { diagnostics: warnings(answer) };
  }

  /** Run a write, committed in the same call; outside a transaction, after the write before it ends. */
  async execute(query: string): Promise<TypeDBServerAnswer> {
    const answer = this.inside() ? await this.run('write', query) : await this.inTurn(() => this.run('write', query));
    return this.answer(answer, DiagnosticCode.wrote);
  }

  /** Run a read. */
  async query(query: string): Promise<TypeDBServerAnswer> {
    return this.answer(await this.run('read', query), DiagnosticCode.projected);
  }

  /** Nothing to do: the server committed each write when it ran, and a transaction commits when its work ends. */
  async persist(): Promise<void> {
    this.assertOpen();
  }

  /**
   * Run `work` in one TypeDB write transaction: every `execute` and `query` it makes on this engine runs in that
   * transaction (a read sees the transaction's own writes), which is committed if `work` resolves and closed
   * unsaved if it throws, rethrowing the same error.
   *
   * @throws the commit's refusal when TypeDB refuses at commit (a missing `@key`, two keys on one instance, an
   * isolation conflict with another writer), after `work` resolved: nothing is kept (ADR-019 D11).
   * @throws `typedb.transaction-failed` when a statement in the transaction was refused and `work` resolved anyway:
   * TypeDB closed the transaction at that refusal, so nothing was committed.
   * @throws `typedb.transaction-expired` when the transaction ran past its timeout.
   *
   * @privateRemarks
   * 🔴 **A refusal inside the transaction ends it on the server** (measured on 3.10.4 in Phase 01): the next query
   * and the commit answer `TSV12` "no open transaction". So the first refusal is remembered, every later call is
   * refused with it, and a work that caught it and resolved is still thrown at, never reported committed.
   */
  async transaction<T>(work: () => Promise<T>): Promise<T> {
    this.assertOpen();
    if (this.inside()) {
      throw refusal(
        `A transaction cannot be opened inside another on the TypeDB server engine for '${this.database}'.`,
        TypeDBServerDiagnosticCode.nestedTransaction,
      );
    }
    return this.inTurn(() => this.transactionNow(work));
  }

  /** The transaction itself, once it is this engine's turn to write. */
  private async transactionNow<T>(work: () => Promise<T>): Promise<T> {
    this.assertOpen();
    const id = unwrap(
      await this.client.openTransaction(this.database, 'write', { transactionTimeoutMillis: this.transactionTimeoutMs }),
    );
    const transaction: OpenTransaction = { id, refused: null, ended: false };
    this.unfinished.add(transaction);
    try {
      let result: T;
      try {
        result = await this.current.run(transaction, work);
      } catch (error) {
        await this.discard(transaction);
        throw error;
      }
      if (transaction.refused) {
        await this.discard(transaction);
        throw failedTransaction(transaction.refused);
      }
      this.assertOpen();
      const committed = await this.client.commit(id);
      if ('failure' in committed) {
        await this.discard(transaction);
        throw this.transactionError(committed.failure);
      }
      return result;
    } finally {
      transaction.ended = true;
      this.unfinished.delete(transaction);
    }
  }

  /**
   * Stop using the server. Later calls are refused, and any transaction still open is closed unsaved.
   *
   * @privateRemarks
   * 🔴 **Never deletes the database** (ADR-019): the conformance oracle deletes its scratch databases on close, and
   * a server's database is shared and outlives any one process.
   */
  async close(): Promise<void> {
    this.closed = true;
    await Promise.all([...this.unfinished].map((transaction) => this.discard(transaction)));
  }

  /**
   * Run `write` once every write asked for before it has ended, whether that one succeeded or not, and answer what
   * it answers.
   */
  private inTurn<T>(write: () => Promise<T>): Promise<T> {
    const turn = this.lastWrite.then(write);
    this.lastWrite = turn.then(
      () => undefined,
      () => undefined,
    );
    return turn;
  }

  /** The open transaction this call is part of, if any. One that has ended is no longer anything's. */
  private inside(): OpenTransaction | undefined {
    const transaction = this.current.getStore();
    return transaction && !transaction.ended ? transaction : undefined;
  }

  /**
   * Close a transaction unsaved. A failure to close is not reported: the transaction is being abandoned, TypeDB may
   * already have closed it, and the error that matters is the one that led here.
   */
  private async discard(transaction: OpenTransaction): Promise<void> {
    if (transaction.ended) return;
    transaction.ended = true;
    await this.client.close(transaction.id);
  }

  /** `TSV12` with no refusal before it means the transaction ran out of time; anything else is TypeDB's refusal. */
  private transactionError(failure: TypeDbFailure): Error {
    if (failure.code === 'TSV12') {
      const timeout =
        this.transactionTimeoutMs === undefined ? "TypeDB's default timeout" : `${this.transactionTimeoutMs} ms`;
      const message =
        `The TypeDB server no longer has this transaction on '${this.database}' open, so nothing in it was kept: ` +
        `it ran past its timeout (${timeout}). TypeDB said: ${failure.message}`;
      return refusal(message, TypeDBServerDiagnosticCode.transactionExpired);
    }
    return failureError(failure);
  }

  private assertOpen(): void {
    if (this.closed) {
      throw refusal(`The TypeDB server engine for '${this.database}' is closed.`, TypeDBServerDiagnosticCode.closed);
    }
  }

  private async run(kind: TypeDbTransactionKind, query: string): Promise<TypeDbAnswer> {
    this.assertOpen();
    const transaction = this.inside();
    const answer = transaction
      ? await this.runIn(transaction, query)
      : unwrap(await this.client.oneShot(this.database, kind, query, { answerCountLimit: ANSWER_COUNT_LIMIT }));
    if (isTruncation(answer.warning)) {
      throw refusal(
        `TypeDB cut the answer short, so it is not returned: ${answer.warning}`,
        TypeDBServerDiagnosticCode.answerTruncated,
      );
    }
    return answer;
  }

  /** One statement in the open transaction. Its refusal is remembered: TypeDB has closed the transaction. */
  private async runIn(transaction: OpenTransaction, query: string): Promise<TypeDbAnswer> {
    if (transaction.refused) throw failedTransaction(transaction.refused);
    const result = await this.client.query(transaction.id, query, { answerCountLimit: ANSWER_COUNT_LIMIT });
    if ('ok' in result) return result.ok;
    const error = this.transactionError(result.failure);
    transaction.refused = error;
    throw error;
  }

  private answer(answer: TypeDbAnswer, fact: string): TypeDBServerAnswer {
    const diagnostics = [diagnostic(fact, 'ran on a TypeDB server', 3), ...warnings(answer)];
    if (answer.answerType === 'conceptDocuments') return { rows: [], documents: answer.answers ?? [], diagnostics };
    const rows = (answer.answers ?? []).map((row) => {
      const data = (row as { data?: Record<string, TypeDbConcept | null> }).data ?? {};
      const cells: Record<string, TypeDBServerCell> = {};
      for (const [variable, concept] of Object.entries(data)) {
        if (concept) cells[variable] = cellOf(concept);
      }
      return cells;
    });
    return { rows, diagnostics };
  }
}

/** A TypeDB write transaction the engine has open. */
interface OpenTransaction {
  readonly id: string;
  /** The first refusal of a statement in it, after which TypeDB has closed it. */
  refused: Error | null;
  /** Committed, closed, or abandoned: nothing more runs in it. */
  ended: boolean;
}

/** Why a transaction whose statement was refused commits nothing, with that refusal as the cause. */
function failedTransaction(refused: Error): Error {
  const message =
    'A statement in this transaction was refused, which closed the transaction on the TypeDB server, so nothing in ' +
    `it was committed and it can run nothing more. The refusal: ${refused.message}`;
  const error = refusal(message, TypeDBServerDiagnosticCode.transactionFailed);
  (error as Error & { cause?: unknown }).cause = refused;
  return error;
}

/** The same as `TypeDBServerEngine.connect`, over a given client. */
export function connectWith(client: TypeDbClient, options: TypeDBServerConnectOptions): Promise<TypeDBServerEngine> {
  return TypeDBServerEngine[OVER](client, options);
}

function cellOf(concept: TypeDbConcept): TypeDBServerCell {
  try {
    return TypeDBServerCell.of(concept);
  } catch (error) {
    if (error instanceof IntegerOutOfRangeError) {
      throw attachDiagnostic(error, diagnostic(TypeDBServerDiagnosticCode.integerOutOfRange, error.message, 1));
    }
    throw error;
  }
}

/**
 * @privateRemarks
 * 🔴 TypeDB 3.10.4 says a cut answer in the `warning` (and HTTP 206, which the driver does not pass on):
 * "Read query results limit (10000) exceeded. Not all answers are returned." A write's says the same with "Write".
 */
function isTruncation(warning: string | null | undefined): warning is string {
  return typeof warning === 'string' && /limit .*exceeded|not all answers are returned/i.test(warning);
}

function warnings(answer: TypeDbAnswer): Diagnostic[] {
  return answer.warning ? [diagnostic(TypeDBServerDiagnosticCode.warning, answer.warning, 2)] : [];
}

function diagnostic(code: string, message: string, severity: 1 | 2 | 3): Diagnostic {
  return { code, message, severity, source: SOURCE, range: WHOLE_DOCUMENT };
}

function refusal(message: string, code: string): Error {
  return attachDiagnostic(new Error(message), diagnostic(code, message, 1));
}

/**
 * A failure thrown with TypeDB's own message and a diagnostic: `TQL…` (a parse error) as the runtime's
 * `parseFailed`, anything else as `typedb.<code>` (ADR-019 D5).
 */
function unwrap<T>(result: TypeDbResult<T>): T {
  if ('ok' in result) return result.ok;
  throw failureError(result.failure);
}

function failureError(failure: TypeDbFailure): Error {
  const code = failure.code?.startsWith('TQL')
    ? DiagnosticCode.parseFailed
    : `typedb.${failure.code ?? failure.status}`;
  return refusal(failure.message, code);
}
