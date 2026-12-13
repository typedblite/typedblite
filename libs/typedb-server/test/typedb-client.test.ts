import { afterEach, describe, expect, it, vi } from 'vitest';

import { addressForMessages, driverClient } from '../src/typedb-client.js';

interface Sent {
  readonly url: string;
  readonly method: string;
  readonly body: unknown;
}

/** A JSON answer as TypeDB sends it: the driver reads a body only when `Content-Length` says there is one. */
const json = (status: number, body: unknown): Response => {
  const text = body === undefined ? '' : JSON.stringify(body);
  return new Response(status === 204 ? null : text, {
    status,
    headers: { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(text)) },
  });
};

/** Stub the global `fetch` the driver calls: sign-in first, then the scripted answers in order. */
function server(...answers: Array<Response | Error>): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', async (url: string, init: { method: string; body?: string }) => {
    sent.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
    if (url.endsWith('/v1/signin')) return json(200, { token: 'token-1' });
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

describe('driverClient', () => {
  it('signs in and answers the version', async () => {
    const sent = server(json(200, { distribution: 'TypeDB CE', version: '3.10.4' }));
    expect(await driverClient(PARAMS).version()).toEqual({ ok: { distribution: 'TypeDB CE', version: '3.10.4' } });
    expect(sent.map((s) => s.url)).toEqual(['http://typedb:8000/v1/signin', 'http://typedb:8000/v1/version']);
  });

  it('answers whether a database exists: 404 is no, anything else failing is a failure', async () => {
    server(json(200, { name: 'app' }), json(404, { code: 'TSV1', message: 'no database' }), json(403, { code: 'AUT2', message: 'denied' }));
    const client = driverClient(PARAMS);
    expect(await client.databaseExists('app')).toEqual({ ok: true });
    expect(await client.databaseExists('missing')).toEqual({ ok: false });
    expect(await client.databaseExists('other')).toEqual({ failure: { status: 403, code: 'AUT2', message: 'denied' } });
  });

  it('creates a database', async () => {
    const sent = server(json(200, undefined), json(409, { code: 'DBE1', message: 'exists' }));
    const client = driverClient(PARAMS);
    expect(await client.createDatabase('fresh')).toEqual({ ok: null });
    expect(sent[1]).toMatchObject({ url: 'http://typedb:8000/v1/databases/fresh', method: 'POST' });
    expect(await client.createDatabase('fresh')).toEqual({ failure: { status: 409, code: 'DBE1', message: 'exists' } });
  });

  it('sends a one-shot query that commits unless it is a read, with the limit and instance types', async () => {
    const answer = { answerType: 'ok', queryType: 'schema', answers: null, warning: null };
    const sent = server(json(200, answer), json(200, answer));
    const client = driverClient(PARAMS);
    expect(await client.oneShot('app', 'schema', 'define entity a;', { answerCountLimit: 7 })).toEqual({ ok: answer });
    await client.oneShot('app', 'read', 'match $a isa a;', { answerCountLimit: 7 });
    expect(sent[1]?.body).toMatchObject({
      databaseName: 'app',
      transactionType: 'schema',
      query: 'define entity a;',
      commit: true,
      queryOptions: { answerCountLimit: 7, includeInstanceTypes: true },
    });
    expect(sent[2]?.body).toMatchObject({ transactionType: 'read', commit: false });
  });

  it('passes a cut answer through, warning and all: the driver does not report the 206', async () => {
    const answer = { answerType: 'conceptRows', answers: [], warning: 'Read query results limit (10000) exceeded.' };
    server(json(206, answer));
    expect(await driverClient(PARAMS).oneShot('app', 'read', 'match $a isa a;', { answerCountLimit: 1 })).toEqual({ ok: answer });
  });

  it('turns an error answer that is JSON but not TypeDB’s, which the driver throws raw, into a failure with its status', async () => {
    server(json(502, { error: 'bad gateway' }));
    const result = await driverClient(PARAMS).version();
    expect(result).toEqual({ failure: { status: 502, code: undefined, message: 'The TypeDB server at http://typedb:8000 answered HTTP 502.' } });
  });

  it('turns an answer that is not JSON at all into an unreadable failure, not an unreachable one', async () => {
    server(new Response('gateway down', { status: 502, headers: { 'Content-Length': '12' } }));
    const result = await driverClient(PARAMS).version();
    expect('failure' in result && result.failure.code).toBe('unreadable');
    expect('failure' in result && result.failure.message).toMatch(/^The TypeDB server at http:\/\/typedb:8000 answered something that is not TypeDB's JSON/);
  });

  it('turns a server it cannot reach into a failure with status 0, naming the address but never the password', async () => {
    server(new TypeError('fetch failed'));
    const result = await driverClient({ ...PARAMS, address: 'http://admin:hunter2@typedb:8000' }).version();
    expect('failure' in result && [result.failure.status, result.failure.code]).toEqual([0, 'unreachable']);
    const message = 'failure' in result ? result.failure.message : '';
    expect(message).toBe('Could not reach the TypeDB server at http://typedb:8000: fetch failed');
    expect(message).not.toMatch(/hunter2|secret-password/);
  });

  it('opens a write transaction with the timeout it was given, and answers its id', async () => {
    const sent = server(json(200, { transactionId: 'tx-1' }), json(200, { transactionId: 'tx-2' }));
    const client = driverClient(PARAMS);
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
    const client = driverClient(PARAMS);
    const missing = await client.openTransaction('app', 'write', {});
    expect('failure' in missing && missing.failure.code).toBe('unreadable');
    expect(await client.openTransaction('gone', 'write', {})).toEqual({
      failure: { status: 404, code: 'TSV1', message: 'no database' },
    });
  });

  it('queries, commits and closes a transaction by its id', async () => {
    const answer = { answerType: 'ok', queryType: 'write', answers: null, warning: null };
    const sent = server(json(200, answer), json(200, undefined), json(200, undefined));
    const client = driverClient(PARAMS);
    expect(await client.query('tx/1', 'insert $p isa person;', { answerCountLimit: 9 })).toEqual({ ok: answer });
    expect(await client.commit('tx/1')).toEqual({ ok: null });
    expect(await client.close('tx/1')).toEqual({ ok: null });
    expect(sent.slice(1).map((s) => s.url)).toEqual([
      'http://typedb:8000/v1/transactions/tx%2F1/query',
      'http://typedb:8000/v1/transactions/tx%2F1/commit',
      'http://typedb:8000/v1/transactions/tx%2F1/close',
    ]);
    expect(sent[1]?.body).toMatchObject({
      query: 'insert $p isa person;',
      queryOptions: { answerCountLimit: 9, includeInstanceTypes: true },
    });
  });

  it('passes a refused commit or close through as a failure', async () => {
    const refused = { code: 'CNT5', message: '[CNT5] card' };
    const gone = { code: 'TSV12', message: '[TSV12] no open transaction' };
    server(json(400, refused), json(404, gone));
    const client = driverClient(PARAMS);
    expect(await client.commit('tx-1')).toEqual({ failure: { status: 400, ...refused } });
    expect(await client.close('tx-1')).toEqual({ failure: { status: 404, ...gone } });
  });

  it('reports a refused sign-in as a failure', async () => {
    vi.stubGlobal('fetch', async () => json(401, { code: 'AUT1', message: 'Invalid credential supplied.' }));
    expect(await driverClient(PARAMS).version()).toEqual({ failure: { status: 401, code: 'AUT1', message: 'Invalid credential supplied.' } });
  });

  it('reports a thrown value that is not an Error', async () => {
    vi.stubGlobal('fetch', async () => {
      throw 'socket hang up';
    });
    const result = await driverClient(PARAMS).version();
    expect('failure' in result && result.failure.message).toBe('Could not reach the TypeDB server at http://typedb:8000: socket hang up');
  });
});

describe('addressForMessages', () => {
  it('takes out a user and password, and names no address that is not a URL', () => {
    expect(addressForMessages('https://u:p@typedb.example.com:1729/')).toBe('https://typedb.example.com:1729');
    expect(addressForMessages('not a url')).toBe('(an address that is not a URL)');
  });
});
