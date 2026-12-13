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

/** A query's answer. A cut answer (HTTP 206) says so only in `warning`. */
export interface TypeDbAnswer {
  readonly answerType: 'ok' | 'conceptRows' | 'conceptDocuments';
  readonly queryType?: string;
  readonly answers: readonly unknown[] | null;
  readonly warning?: string | null;
}

/**
 * A refusal, or a failure to get one. `code` is TypeDB's own (`CNT9`), or `unreachable` when no answer came back, or
 * `timeout` when none came back in time, or `unreadable` when the answer was not TypeDB's JSON, or `undefined` when an
 * error answer named no code. `status` is 0 when there is no HTTP status to give.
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
 * 🔴 **The only place that speaks TypeDB's HTTP API** (ADR-019 D2, as amended in Phase 02). It began as a wrapper
 * over `@typedb/driver-http` 3.10.0 and became our own client when Phase 01 found that the driver reads an integer
 * past 2^53 as a different number and cannot time out a request.
 */
export interface TypeDbClient {
  /** Signs in (the client signs in on first use) and answers the server's distribution and version. */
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
  /** How long one request may take, in milliseconds, before it fails with `timeout`. Default five minutes. */
  readonly requestTimeoutMs?: number;
}

/** The default `requestTimeoutMs`: five minutes, so a server that stops answering fails a call instead of hanging it. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 300_000;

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

/**
 * Read TypeDB's JSON with every integer exact: one past ±2^53 becomes a `bigint` rather than a different `number`.
 *
 * @privateRemarks
 * 🔴 `JSON.parse` hands a reviver each number's source text (Node 22), so `9007199254740993` is read from its digits
 * instead of from the `number` it has already been rounded to. Only integers are touched: a number with a fraction or
 * an exponent stays a `number`. On a runtime without source text the number is kept as parsed, and `value-text.ts`
 * refuses an integer that may have lost precision.
 */
export function parseExactJson(text: string): unknown {
  return JSON.parse(text, (_key, value: unknown, context?: { source?: string }) => {
    if (typeof value !== 'number' || Number.isSafeInteger(value)) return value;
    const source = context?.source;
    return source !== undefined && /^-?\d+$/.test(source) ? BigInt(source) : value;
  });
}

/**
 * The address without a user or password, which `fetch` refuses in a URL (and would print in its error).
 */
function originOf(address: string): string {
  try {
    const url = new URL(address);
    url.username = '';
    url.password = '';
    return url.toString().replace(/\/+$/, '');
  } catch {
    return address.replace(/\/+$/, '');
  }
}

/** A TypeDB error body: `{ code, message }`. */
function isTypeDbError(body: unknown): body is { readonly code: string; readonly message: string } {
  return (
    typeof body === 'object' &&
    body !== null &&
    typeof (body as { code?: unknown }).code === 'string' &&
    typeof (body as { message?: unknown }).message === 'string'
  );
}

/**
 * Our own client for TypeDB 3.x's HTTP API, over the global `fetch` (ADR-019 D2, as amended in Phase 02).
 *
 * Signs in on first use with `POST /v1/signin` and sends the token as a bearer; when a call answers 401 (the token
 * expired) it signs in again once and repeats the call. Every request is bounded by `requestTimeoutMs`.
 */
export function httpClient(params: TypeDbClientParams): TypeDbClient {
  const origin = originOf(params.address);
  const where = addressForMessages(params.address);
  const timeoutMs = params.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  let token: Promise<TypeDbResult<string>> | undefined;

  /** One HTTP exchange: never throws, and reads the body as TypeDB's JSON with exact integers. */
  async function exchange(
    method: string,
    path: string,
    body: unknown,
    bearer: string | undefined,
  ): Promise<{ readonly status: number; readonly body: unknown } | { readonly failure: TypeDbFailure }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (bearer !== undefined) headers['Authorization'] = `Bearer ${bearer}`;
    let response: Response;
    let text: string;
    try {
      response = await fetch(`${origin}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      text = await response.text();
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        const message = `The TypeDB server at ${where} did not answer within ${timeoutMs} ms.`;
        return { failure: { status: 0, code: 'timeout', message } };
      }
      const reason = error instanceof Error ? error.message : String(error);
      return { failure: { status: 0, code: 'unreachable', message: `Could not reach the TypeDB server at ${where}: ${reason}` } };
    }
    if (text === '') return { status: response.status, body: null };
    try {
      return { status: response.status, body: parseExactJson(text) };
    } catch (error) {
      if (!response.ok) return { status: response.status, body: undefined };
      const reason = error instanceof Error ? error.message : String(error);
      const message = `The TypeDB server at ${where} answered something that is not TypeDB's JSON: ${reason}`;
      return { failure: { status: response.status, code: 'unreadable', message } };
    }
  }

  /** An answer that is not 2xx, as a failure: TypeDB's own code when the body has one. */
  function refused(status: number, body: unknown): TypeDbFailure {
    if (isTypeDbError(body)) return { status, code: body.code, message: body.message };
    return { status, code: undefined, message: `The TypeDB server at ${where} answered HTTP ${status}.` };
  }

  /** Sign in, sharing one sign-in between calls made at the same time. */
  function signIn(): Promise<TypeDbResult<string>> {
    token = (async (): Promise<TypeDbResult<string>> => {
      const answer = await exchange('POST', '/v1/signin', { username: params.username, password: params.password }, undefined);
      if ('failure' in answer) return answer;
      if (answer.status < 200 || answer.status >= 300) return { failure: refused(answer.status, answer.body) };
      const value = (answer.body as { token?: unknown } | null)?.token;
      if (typeof value === 'string') return { ok: value };
      const message = `The TypeDB server at ${where} accepted the sign-in but answered no token.`;
      return { failure: { status: answer.status, code: 'unreadable', message } };
    })();
    const attempt = token;
    // A failed sign-in is not kept: the next call tries again.
    void attempt.then((result) => {
      if ('failure' in result && token === attempt) token = undefined;
    });
    return attempt;
  }

  /** A call to the API, signed in, answering the body of a 2xx (206 included) or why there is none. */
  async function call(method: string, path: string, body?: unknown): Promise<TypeDbResult<unknown>> {
    for (let attempt = 0; ; attempt += 1) {
      const signedIn = await (token ?? signIn());
      if ('failure' in signedIn) return signedIn;
      const answer = await exchange(method, path, body, signedIn.ok);
      if ('failure' in answer) return answer;
      if (answer.status === 401 && attempt === 0) {
        token = undefined;
        continue;
      }
      if (answer.status >= 200 && answer.status < 300) return { ok: answer.body };
      return { failure: refused(answer.status, answer.body) };
    }
  }

  const path = (...parts: readonly string[]): string => `/v1/${parts.map((p, i) => (i % 2 === 1 ? encodeURIComponent(p) : p)).join('/')}`;
  const queryOptions = (answerCountLimit: number) => ({ answerCountLimit, includeInstanceTypes: true });
  const nothing = (result: TypeDbResult<unknown>): TypeDbResult<null> => ('ok' in result ? { ok: null } : result);

  return {
    version: () => call('GET', '/v1/version') as Promise<TypeDbResult<{ readonly distribution: string; readonly version: string }>>,
    async databaseExists(name) {
      const result = await call('GET', path('databases', name));
      if ('ok' in result) return { ok: true };
      return result.failure.status === 404 ? { ok: false } : result;
    },
    createDatabase: async (name) => nothing(await call('POST', path('databases', name), {})),
    oneShot: (database, kind, query, options) =>
      call('POST', '/v1/query', {
        query,
        commit: kind !== 'read',
        databaseName: database,
        transactionType: kind,
        queryOptions: queryOptions(options.answerCountLimit),
      }) as Promise<TypeDbResult<TypeDbAnswer>>,
    async openTransaction(database, kind, options) {
      const result = await call('POST', '/v1/transactions/open', {
        databaseName: database,
        transactionType: kind,
        ...(options.transactionTimeoutMillis === undefined
          ? {}
          : { transactionOptions: { transactionTimeoutMillis: options.transactionTimeoutMillis } }),
      });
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
      call('POST', path('transactions', transactionId, 'query'), {
        query,
        queryOptions: queryOptions(options.answerCountLimit),
      }) as Promise<TypeDbResult<TypeDbAnswer>>,
    commit: async (transactionId) => nothing(await call('POST', path('transactions', transactionId, 'commit'), {})),
    close: async (transactionId) => nothing(await call('POST', path('transactions', transactionId, 'close'), {})),
  };
}
