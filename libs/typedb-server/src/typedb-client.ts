import { TypeDBHttpDriver, type ApiResponse } from '@typedb/driver-http';

/** The transaction a one-shot query runs in. */
export type TypeDbTransactionKind = 'read' | 'write' | 'schema';

/** One concept as TypeDB's HTTP API answers it, read loosely: only what the adapter's cells use. */
export interface TypeDbConcept {
  readonly kind: string;
  readonly iid?: string;
  readonly label?: string;
  readonly type?: { readonly kind: string; readonly label: string; readonly valueType?: string } | null;
  readonly value?: unknown;
  readonly valueType?: string;
}

/** A query's answer. `warning` is in TypeDB's JSON though not in the driver's types. */
export interface TypeDbAnswer {
  readonly answerType: 'ok' | 'conceptRows' | 'conceptDocuments';
  readonly queryType?: string;
  readonly answers: readonly unknown[] | null;
  readonly warning?: string | null;
}

/**
 * A refusal, or a failure to get one. `code` is TypeDB's own (`CNT9`), or `unreachable` when no answer came back, or
 * `unreadable` when the answer was not TypeDB's JSON, or `undefined` when an error answer named no code. `status` is
 * 0 when there is no HTTP status to give.
 */
export interface TypeDbFailure {
  readonly status: number;
  readonly code: string | undefined;
  readonly message: string;
}

/** What every client call answers: the result, or why there is none. Never throws. */
export type TypeDbResult<T> = { readonly ok: T } | { readonly failure: TypeDbFailure };

/**
 * The few calls the adapter makes of a TypeDB server.
 *
 * @privateRemarks
 * 🔴 **The only place that knows the driver** (ADR-019 D2). Replacing `@typedb/driver-http` with our own client is
 * this file. Phase 01 found two reasons that may be wanted: driver 3.10.0 parses answers with `Response.json()`, so an
 * integer past 2^53 arrives as a different number, and it takes no timeout.
 */
export interface TypeDbClient {
  /** Signs in (the driver signs in on first use) and answers the server's distribution and version. */
  version(): Promise<TypeDbResult<{ readonly distribution: string; readonly version: string }>>;
  /** Whether the server has this database. */
  databaseExists(name: string): Promise<TypeDbResult<boolean>>;
  /** Create a database. */
  createDatabase(name: string): Promise<TypeDbResult<null>>;
  /** One query in a transaction of its own, committed in the same call unless it is a read. */
  oneShot(
    database: string,
    kind: TypeDbTransactionKind,
    query: string,
    options: { readonly answerCountLimit: number },
  ): Promise<TypeDbResult<TypeDbAnswer>>;
  /** Open a transaction and answer its id. `transactionTimeoutMillis` is TypeDB's own, passed through when given. */
  openTransaction(
    database: string,
    kind: TypeDbTransactionKind,
    options: { readonly transactionTimeoutMillis?: number },
  ): Promise<TypeDbResult<string>>;
  /** One query in an open transaction. */
  query(
    transactionId: string,
    query: string,
    options: { readonly answerCountLimit: number },
  ): Promise<TypeDbResult<TypeDbAnswer>>;
  /** Commit an open transaction. TypeDB closes it either way. */
  commit(transactionId: string): Promise<TypeDbResult<null>>;
  /** Close an open transaction without committing: everything written in it is discarded. */
  close(transactionId: string): Promise<TypeDbResult<null>>;
}

/** Where to reach a server, and as whom. */
export interface TypeDbClientParams {
  readonly address: string;
  readonly username: string;
  readonly password: string;
}

/** The address with any user and password taken out, for messages. */
export function addressForMessages(address: string): string {
  try {
    const url = new URL(address);
    url.username = '';
    url.password = '';
    return url.toString().replace(/\/$/, '');
  } catch {
    return '(an address that is not a URL)';
  }
}

/** The client over `@typedb/driver-http`. */
export function driverClient(params: TypeDbClientParams): TypeDbClient {
  const driver = new TypeDBHttpDriver({
    username: params.username,
    password: params.password,
    addresses: [params.address],
  });
  const where = addressForMessages(params.address);

  /**
   * @privateRemarks
   * 🔴 The driver throws in three cases instead of answering `err`: `fetch` itself fails (no server, refused, DNS); the
   * body is not JSON (`Response.json()` throws a `SyntaxError`, found by this file's spec with a proxy's plain-text
   * 502); and the body is JSON but not TypeDB's `{code, message}` (it throws the raw `Response`). Each becomes a
   * failure here, so nothing above this file sees a `Response` or a driver type.
   */
  async function call<T>(work: () => Promise<ApiResponse<T>>): Promise<TypeDbResult<T>> {
    try {
      const response = await work();
      if ('err' in response) {
        return { failure: { status: response.status, code: response.err.code, message: response.err.message } };
      }
      return { ok: response.ok };
    } catch (error) {
      if (typeof Response !== 'undefined' && error instanceof Response) {
        return {
          failure: { status: error.status, code: undefined, message: `The TypeDB server at ${where} answered HTTP ${error.status}.` },
        };
      }
      if (error instanceof SyntaxError) {
        return {
          failure: {
            status: 0,
            code: 'unreadable',
            message: `The TypeDB server at ${where} answered something that is not TypeDB's JSON: ${error.message}`,
          },
        };
      }
      const reason = error instanceof Error ? error.message : String(error);
      return { failure: { status: 0, code: 'unreachable', message: `Could not reach the TypeDB server at ${where}: ${reason}` } };
    }
  }

  return {
    version: () => call(() => driver.version()),
    async databaseExists(name) {
      const result = await call(() => driver.getDatabase(name));
      if ('ok' in result) return { ok: true };
      return result.failure.status === 404 ? { ok: false } : result;
    },
    async createDatabase(name) {
      const result = await call(() => driver.createDatabase(name));
      return 'ok' in result ? { ok: null } : result;
    },
    oneShot: (database, kind, query, options) =>
      call(
        () =>
          driver.oneShotQuery(query, kind !== 'read', database, kind, undefined, {
            answerCountLimit: options.answerCountLimit,
            includeInstanceTypes: true,
          }) as Promise<ApiResponse<TypeDbAnswer>>,
      ),
    async openTransaction(database, kind, options) {
      const transactionOptions =
        options.transactionTimeoutMillis === undefined
          ? undefined
          : { transactionTimeoutMillis: options.transactionTimeoutMillis };
      const result = await call(() => driver.openTransaction(database, kind, transactionOptions));
      if (!('ok' in result)) return result;
      const id = (result.ok as { transactionId?: unknown } | null)?.transactionId;
      return typeof id === 'string'
        ? { ok: id }
        : {
            failure: {
              status: 0,
              code: 'unreadable',
              message: `The TypeDB server at ${where} opened a transaction but answered no transaction id.`,
            },
          };
    },
    query: (transactionId, query, options) =>
      call(
        () =>
          driver.query(transactionId, query, {
            answerCountLimit: options.answerCountLimit,
            includeInstanceTypes: true,
          }) as Promise<ApiResponse<TypeDbAnswer>>,
      ),
    async commit(transactionId) {
      const result = await call(() => driver.commitTransaction(transactionId));
      return 'ok' in result ? { ok: null } : result;
    },
    async close(transactionId) {
      const result = await call(() => driver.closeTransaction(transactionId));
      return 'ok' in result ? { ok: null } : result;
    },
  };
}
