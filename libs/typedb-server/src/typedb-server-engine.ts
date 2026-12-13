import type { EmbeddedDatabase } from '@typedblite/node-host';
import { DiagnosticCode, WHOLE_DOCUMENT, attachDiagnostic, type ExecutionReport } from '@typedblite/runtime';

import {
  addressForMessages,
  driverClient,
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
}

/** A row of a TypeDB server's answer: one cell per variable that was bound. */
export type TypeDBServerRow = Readonly<Record<string, TypeDBServerCell>>;

/** What `execute` and `query` answer: rows, or a `fetch`'s documents, and the facts of the run. */
export interface TypeDBServerAnswer extends ExecutionReport {
  readonly rows: readonly TypeDBServerRow[];
  /** A `fetch`'s documents, as TypeDB gave them. */
  readonly documents?: readonly unknown[];
}

/**
 * The engine port, `EmbeddedDatabase`, over a TypeDB 3.x server reached through its HTTP API (ADR-019). Give it to
 * `TypeDBLiteDatabase.open({ name, engine })`, or to `openSchemaDatabase`, in place of the local engine.
 *
 * Outside a transaction each call is one query in a transaction of its own, committed in the same call, so a
 * constraint TypeDB checks at commit is that call's error.
 *
 * @privateRemarks
 * 🔴 **No `transaction` yet.** Transactions are Phase 02 of the feature. Until then `TypeDBLiteDatabase.transaction`
 * refuses this engine by name, which the port requires of an engine with none (it may not run the work without
 * atomicity).
 */
export class TypeDBServerEngine implements EmbeddedDatabase {
  private closed = false;

  private constructor(
    private readonly client: TypeDbClient,
    /** The database on the server this engine reads and writes. */
    public readonly database: string,
  ) {}

  /**
   * Sign in, check the database, and create it only when told to.
   *
   * @throws when the server cannot be reached or refuses the sign-in, and when the database is missing and
   * `createDatabase` is not `'if-missing'`.
   */
  static async connect(options: TypeDBServerConnectOptions): Promise<TypeDBServerEngine> {
    return connectWith(driverClient(options), options);
  }

  /** Shared by `connect` and the specs, which give a stub client; keyed by a symbol so it is not public. */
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
    return new TypeDBServerEngine(client, options.database);
  }

  /** Apply a `define` block, in a schema transaction of its own. */
  async define(schema: string): Promise<ExecutionReport> {
    const answer = await this.run('schema', schema);
    return { diagnostics: warnings(answer) };
  }

  /** Run a write, committed in the same call. */
  async execute(query: string): Promise<TypeDBServerAnswer> {
    return this.answer(await this.run('write', query), DiagnosticCode.wrote);
  }

  /** Run a read. */
  async query(query: string): Promise<TypeDBServerAnswer> {
    return this.answer(await this.run('read', query), DiagnosticCode.projected);
  }

  /** Nothing to do: the server committed each write when it ran. */
  async persist(): Promise<void> {
    this.assertOpen();
  }

  /**
   * Stop using the server. Later calls are refused.
   *
   * @privateRemarks
   * 🔴 **Never deletes the database** (ADR-019): the conformance oracle deletes its scratch databases on close, and
   * a server's database is shared and outlives any one process.
   */
  async close(): Promise<void> {
    this.closed = true;
  }

  private assertOpen(): void {
    if (this.closed) {
      throw refusal(`The TypeDB server engine for '${this.database}' is closed.`, TypeDBServerDiagnosticCode.closed);
    }
  }

  private async run(kind: TypeDbTransactionKind, query: string): Promise<TypeDbAnswer> {
    this.assertOpen();
    const answer = unwrap(await this.client.oneShot(this.database, kind, query, { answerCountLimit: ANSWER_COUNT_LIMIT }));
    if (isTruncation(answer.warning)) {
      throw refusal(
        `TypeDB cut the answer short, so it is not returned: ${answer.warning}`,
        TypeDBServerDiagnosticCode.answerTruncated,
      );
    }
    return answer;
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
