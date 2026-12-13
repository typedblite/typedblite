import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_REQUEST_TIMEOUT_MS, addressForMessages, httpClient, parseExactJson } from '../src/typedb-client.js';

interface Sent {
  readonly url: string;
  readonly method: string;
  readonly authorization: string | undefined;
  readonly body: unknown;
}

interface Init {
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body?: string;
  readonly signal?: AbortSignal;
}

/** A JSON answer as TypeDB sends it. */
const json = (status: number, body: unknown): Response =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** An answer whose body is the text given, as is. */
const raw = (status: number, text: string): Response => new Response(text, { status });

/** Stub the global `fetch`: sign-in answers a token, then the scripted answers in order. */
function server(...answers: Array<Response | Error>): Sent[] {
  const sent: Sent[] = [];
  let tokens = 0;
  vi.stubGlobal('fetch', async (url: string, init: Init) => {
    sent.push({ url, method: init.method, authorization: init.headers['Authorization'], body: init.body ? JSON.parse(init.body) : undefined });
    if (url.endsWith('/v1/signin')) {
      tokens += 1;
      return json(200, { token: `token-${tokens}` });
    }
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next ?? json(500, { code: 'X', message: 'unscripted' });
  });
  return sent;
}

const PARAMS = { address: 'http://typedb:8000', username: 'admin', password: 'secret-password' };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('httpClient', () => {
  it('signs in, sends the token as a bearer, and answers the version', async () => {
    const sent = server(json(200, { distribution: 'TypeDB CE', version: '3.10.4' }));
    expect(await httpClient(PARAMS).version()).toEqual({ ok: { distribution: 'TypeDB CE', version: '3.10.4' } });
    expect(sent).toEqual([
      { url: 'http://typedb:8000/v1/signin', method: 'POST', authorization: undefined, body: { username: 'admin', password: 'secret-password' } },
      { url: 'http://typedb:8000/v1/version', method: 'GET', authorization: 'Bearer token-1', body: undefined },
    ]);
  });

  it('signs in once for calls made at the same time, and keeps the token for later calls', async () => {
    const answer = { distribution: 'TypeDB CE', version: '3.10.4' };
    const sent = server(json(200, answer), json(200, answer), json(200, answer));
    const client = httpClient({ ...PARAMS, address: 'http://typedb:8000/' });
    await Promise.all([client.version(), client.version()]);
    await client.version();
    expect(sent.map((s) => s.url.replace('http://typedb:8000', ''))).toEqual(['/v1/signin', '/v1/version', '/v1/version', '/v1/version']);
  });

  it('signs in again once when a call answers 401, and repeats the call', async () => {
    const expired = { code: 'AUT3', message: 'token expired' };
    const sent = server(json(401, expired), json(200, { distribution: 'TypeDB CE', version: '3.10.4' }), json(401, expired), json(401, expired));
    const client = httpClient(PARAMS);
    expect(await client.version()).toMatchObject({ ok: { version: '3.10.4' } });
    expect(sent.map((s) => s.authorization)).toEqual([undefined, 'Bearer token-1', undefined, 'Bearer token-2']);
    expect(await client.version()).toEqual({ failure: { status: 401, ...expired } });
  });

  it('reports a refused sign-in as a failure, and tries the sign-in again on the next call', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      return json(401, { code: 'AUT1', message: 'Invalid credential supplied.' });
    });
    const client = httpClient(PARAMS);
    expect(await client.version()).toEqual({ failure: { status: 401, code: 'AUT1', message: 'Invalid credential supplied.' } });
    await client.version();
    expect(calls).toBe(2);
  });

  it('refuses a sign-in that answers no token', async () => {
    vi.stubGlobal('fetch', async () => json(200, {}));
    const result = await httpClient(PARAMS).version();
    expect('failure' in result && result.failure.code).toBe('unreadable');
  });

  it('answers whether a database exists: 404 is no, anything else failing is a failure', async () => {
    const sent = server(json(200, { name: 'app' }), json(404, { code: 'TSV1', message: 'no database' }), json(403, { code: 'AUT2', message: 'denied' }));
    const client = httpClient(PARAMS);
    expect(await client.databaseExists('a/b')).toEqual({ ok: true });
    expect(sent[1]?.url).toBe('http://typedb:8000/v1/databases/a%2Fb');
    expect(await client.databaseExists('missing')).toEqual({ ok: false });
    expect(await client.databaseExists('other')).toEqual({ failure: { status: 403, code: 'AUT2', message: 'denied' } });
  });

  it('creates a database', async () => {
    const sent = server(json(200, undefined), json(409, { code: 'DBE1', message: 'exists' }));
    const client = httpClient(PARAMS);
    expect(await client.createDatabase('fresh')).toEqual({ ok: null });
    expect(sent[1]).toMatchObject({ url: 'http://typedb:8000/v1/databases/fresh', method: 'POST' });
    expect(await client.createDatabase('fresh')).toEqual({ failure: { status: 409, code: 'DBE1', message: 'exists' } });
  });

  it('sends a one-shot query that commits unless it is a read, with the limit and instance types', async () => {
    const answer = { answerType: 'ok', queryType: 'schema', answers: null, warning: null };
    const sent = server(json(200, answer), json(200, answer));
    const client = httpClient(PARAMS);
    expect(await client.oneShot('app', 'schema', 'define entity a;', { answerCountLimit: 7 })).toEqual({ ok: answer });
    await client.oneShot('app', 'read', 'match $a isa a;', { answerCountLimit: 7 });
    expect(sent[1]).toMatchObject({
      url: 'http://typedb:8000/v1/query',
      body: {
        databaseName: 'app',
        transactionType: 'schema',
        query: 'define entity a;',
        commit: true,
        queryOptions: { answerCountLimit: 7, includeInstanceTypes: true },
      },
    });
    expect(sent[2]?.body).toMatchObject({ transactionType: 'read', commit: false });
  });

  it('passes a cut answer through, warning and all: the cut is read from the warning, not the 206', async () => {
    const answer = { answerType: 'conceptRows', answers: [], warning: 'Read query results limit (10000) exceeded.' };
    server(json(206, answer));
    expect(await httpClient(PARAMS).oneShot('app', 'read', 'match $a isa a;', { answerCountLimit: 1 })).toEqual({ ok: answer });
  });

  it('reads an integer past 2^53 exactly, as a bigint, and leaves other numbers as numbers', async () => {
    const text =
      '{"answerType":"conceptRows","answers":[{"data":{"n":{"kind":"attribute","value":9007199254740993},' +
      '"m":{"kind":"attribute","value":-12345678901234567890},"d":{"kind":"attribute","value":1.5},"s":{"kind":"attribute","value":42}}}]}';
    server(raw(200, text));
    const result = await httpClient(PARAMS).oneShot('app', 'read', 'match $n isa n;', { answerCountLimit: 1 });
    const data = 'ok' in result ? (result.ok.answers?.[0] as { data: Record<string, { value: unknown }> }).data : {};
    expect([data['n']?.value, data['m']?.value, data['d']?.value, data['s']?.value]).toEqual([
      9007199254740993n,
      -12345678901234567890n,
      1.5,
      42,
    ]);
  });

  it('turns an error answer that is JSON but not TypeDB’s into a failure with its status', async () => {
    server(json(502, { error: 'bad gateway' }));
    expect(await httpClient(PARAMS).version()).toEqual({
      failure: { status: 502, code: undefined, message: 'The TypeDB server at http://typedb:8000 answered HTTP 502.' },
    });
  });

  it('turns an error answer that is not JSON at all, or empty, into a failure with its status', async () => {
    server(raw(502, 'gateway down'), raw(503, ''));
    const client = httpClient(PARAMS);
    expect(await client.version()).toEqual({
      failure: { status: 502, code: undefined, message: 'The TypeDB server at http://typedb:8000 answered HTTP 502.' },
    });
    expect(await client.version()).toMatchObject({ failure: { status: 503, code: undefined } });
  });

  it('turns a success answer that is not JSON into an unreadable failure, not an unreachable one', async () => {
    server(raw(200, '<html>a proxy page</html>'));
    const result = await httpClient(PARAMS).version();
    expect('failure' in result && [result.failure.status, result.failure.code]).toEqual([200, 'unreadable']);
    expect('failure' in result && result.failure.message).toMatch(/^The TypeDB server at http:\/\/typedb:8000 answered something that is not TypeDB's JSON/);
  });

  it('turns a server it cannot reach into a failure with status 0, never sending or naming the password in the address', async () => {
    const sent = server(new TypeError('fetch failed'));
    const result = await httpClient({ ...PARAMS, address: 'http://admin:hunter2@typedb:8000' }).version();
    expect('failure' in result && [result.failure.status, result.failure.code]).toEqual([0, 'unreachable']);
    const message = 'failure' in result ? result.failure.message : '';
    expect(message).toBe('Could not reach the TypeDB server at http://typedb:8000: fetch failed');
    expect(message).not.toMatch(/hunter2|secret-password/);
    expect(sent.map((s) => s.url)).toEqual(['http://typedb:8000/v1/signin', 'http://typedb:8000/v1/version']);
  });

  it('keeps an address that is not a URL as given, and names none in messages', async () => {
    const sent = server(new TypeError('Invalid URL'));
    const result = await httpClient({ ...PARAMS, address: 'no address here/' }).version();
    expect(sent[0]?.url).toBe('no address here/v1/signin');
    expect('failure' in result && result.failure.message).toBe('Could not reach the TypeDB server at (an address that is not a URL): Invalid URL');
  });

  it('fails a request that takes longer than requestTimeoutMs with a timeout', async () => {
    vi.stubGlobal('fetch', (url: string, init: Init) => {
      if (url.endsWith('/v1/signin')) return Promise.resolve(json(200, { token: 't' }));
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });
    });
    expect(await httpClient({ ...PARAMS, requestTimeoutMs: 20 }).version()).toEqual({
      failure: { status: 0, code: 'timeout', message: 'The TypeDB server at http://typedb:8000 did not answer within 20 ms.' },
    });
  });

  it('bounds every request by five minutes when no timeout is given', async () => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal('fetch', async (_url: string, init: Init) => {
      signal = init.signal;
      return json(200, { token: 't' });
    });
    await httpClient(PARAMS).version();
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(DEFAULT_REQUEST_TIMEOUT_MS).toBe(300_000);
  });

  it('opens a write transaction with the timeout it was given, and answers its id', async () => {
    const sent = server(json(200, { transactionId: 'tx-1' }), json(200, { transactionId: 'tx-2' }));
    const client = httpClient(PARAMS);
    expect(await client.openTransaction('app', 'write', { transactionTimeoutMillis: 1500 })).toEqual({ ok: 'tx-1' });
    expect(sent[1]).toMatchObject({
      url: 'http://typedb:8000/v1/transactions/open',
      method: 'POST',
      body: { databaseName: 'app', transactionType: 'write', transactionOptions: { transactionTimeoutMillis: 1500 } },
    });
    expect(await client.openTransaction('app', 'write', {})).toEqual({ ok: 'tx-2' });
    expect(sent[2]?.body).not.toHaveProperty('transactionOptions');
  });

  it('refuses an opened transaction that came back with no id, and passes a refusal to open through', async () => {
    server(json(200, {}), json(404, { code: 'TSV1', message: 'no database' }));
    const client = httpClient(PARAMS);
    const missing = await client.openTransaction('app', 'write', {});
    expect('failure' in missing && missing.failure.code).toBe('unreadable');
    expect(await client.openTransaction('gone', 'write', {})).toEqual({
      failure: { status: 404, code: 'TSV1', message: 'no database' },
    });
  });

  it('queries, commits and closes a transaction by its id', async () => {
    const answer = { answerType: 'ok', queryType: 'write', answers: null, warning: null };
    const sent = server(json(200, answer), json(200, undefined), json(200, undefined));
    const client = httpClient(PARAMS);
    expect(await client.query('tx/1', 'insert $p isa person;', { answerCountLimit: 9 })).toEqual({ ok: answer });
    expect(await client.commit('tx/1')).toEqual({ ok: null });
    expect(await client.close('tx/1')).toEqual({ ok: null });
    expect(sent.slice(1).map((s) => s.url)).toEqual([
      'http://typedb:8000/v1/transactions/tx%2F1/query',
      'http://typedb:8000/v1/transactions/tx%2F1/commit',
      'http://typedb:8000/v1/transactions/tx%2F1/close',
    ]);
    expect(sent[1]?.body).toEqual({
      query: 'insert $p isa person;',
      queryOptions: { answerCountLimit: 9, includeInstanceTypes: true },
    });
  });

  it('passes a refused commit or close through as a failure', async () => {
    const refused = { code: 'CNT5', message: '[CNT5] card' };
    const gone = { code: 'TSV12', message: '[TSV12] no open transaction' };
    server(json(400, refused), json(404, gone));
    const client = httpClient(PARAMS);
    expect(await client.commit('tx-1')).toEqual({ failure: { status: 400, ...refused } });
    expect(await client.close('tx-1')).toEqual({ failure: { status: 404, ...gone } });
  });

  it('reports a thrown value that is not an Error', async () => {
    vi.stubGlobal('fetch', async () => {
      throw 'socket hang up';
    });
    const result = await httpClient(PARAMS).version();
    expect('failure' in result && result.failure.message).toBe('Could not reach the TypeDB server at http://typedb:8000: socket hang up');
  });
});

describe('parseExactJson', () => {
  it('reads integers past the safe range from their digits, and nothing else differently', () => {
    expect(parseExactJson('[9007199254740991, 9007199254740992, -9007199254740993, 1e20, 2.5, "9007199254740993", null]')).toEqual([
      9007199254740991,
      9007199254740992n,
      -9007199254740993n,
      1e20,
      2.5,
      '9007199254740993',
      null,
    ]);
  });
});

describe('addressForMessages', () => {
  it('takes out a user and password, and names no address that is not a URL', () => {
    expect(addressForMessages('https://u:p@typedb.example.com:1729/')).toBe('https://typedb.example.com:1729');
    expect(addressForMessages('not a url')).toBe('(an address that is not a URL)');
  });
});
