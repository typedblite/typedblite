import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MAX_PROGRAM_BYTES,
  shownAddress,
  typedbDevMiddleware,
  typedbDevServer,
  typedbDevSettings,
  type TypeDbDevServer,
  type TypeDbDevSettings,
} from '../src/dev/typedb-dev';
import type { AsyncEngine } from '../src/run';

const SETTINGS = typedbDevSettings({});
const SCHEMA = 'define attribute name, value string; entity person, owns name @key;';

describe('the settings', () => {
  it('default to the server `npm run dev:typedb` starts, and a database of the playground’s own', () => {
    expect(SETTINGS).toEqual({
      address: 'http://localhost:8000',
      username: 'admin',
      password: 'password',
      database: 'typedblite_playground',
    });
  });

  it('read the same names as tools/dev-typedb.mjs', () => {
    const settings = typedbDevSettings({
      TYPEDB_URL: 'http://typedb.test:1729//',
      TYPEDB_USERNAME: 'u',
      TYPEDB_PASSWORD: 'p',
      TYPEDB_PLAYGROUND_DATABASE: 'scratch',
    });
    expect(settings).toEqual({ address: 'http://typedb.test:1729', username: 'u', password: 'p', database: 'scratch' });
  });

  it("refuse the data store's database, which every run would delete", () => {
    expect(typedbDevSettings({ TYPEDB_PLAYGROUND_DATABASE: 'typedblite_dev' }).refused).toMatch(/data store/);
    expect(typedbDevSettings({ TYPEDB_DATABASE: 'mine', TYPEDB_PLAYGROUND_DATABASE: 'mine' }).refused).toMatch(/TYPEDB_PLAYGROUND_DATABASE/);
    expect(typedbDevSettings({ TYPEDB_DATABASE: 'mine' }).refused).toBeUndefined();
  });

  it('never show a user or password in the address', () => {
    expect(shownAddress('http://admin:secret@typedb.test:8000/')).toBe('http://typedb.test:8000');
    expect(shownAddress('not a url')).toBe('(an address that is not a URL)');
  });
});

/** A stand-in for TypeDB's HTTP API: answers by method and path, and records what was asked. */
function fakeTypeDb(answers: Record<string, () => Response | Promise<Response>>) {
  const asked: string[] = [];
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    const key = `${init.method} ${new URL(url).pathname}`;
    asked.push(key);
    const answer = answers[key];
    if (!answer) throw new Error(`unexpected ${key}`);
    return answer();
  });
  return { asked, fetcher };
}
const ok = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });
const signedIn = { 'POST /v1/signin': ok({ token: 't' }) };

describe('the server', () => {
  it('signs in and answers its version, sending the token', async () => {
    const { fetcher } = fakeTypeDb({ ...signedIn, 'GET /v1/version': ok({ distribution: 'TypeDB CE', version: '3.10.4' }) });
    expect(await typedbDevServer(SETTINGS, fetcher).version()).toBe('3.10.4');
    expect(fetcher.mock.calls[1]![1].headers).toMatchObject({ Authorization: 'Bearer t' });
  });

  it('answers "unknown" for a version it cannot read, and refuses a version it is not given', async () => {
    expect(await typedbDevServer(SETTINGS, fakeTypeDb({ ...signedIn, 'GET /v1/version': ok({}) }).fetcher).version()).toBe('unknown');
    await expect(typedbDevServer(SETTINGS, fakeTypeDb({ ...signedIn, 'GET /v1/version': ok({}, 500) }).fetcher).version()).rejects.toThrow(/HTTP 500/);
  });

  it('says why when the sign-in fails', async () => {
    await expect(typedbDevServer(SETTINGS, fakeTypeDb({ 'POST /v1/signin': ok({}, 401) }).fetcher).version()).rejects.toThrow(/refused the sign-in \(HTTP 401\)/);
    await expect(typedbDevServer(SETTINGS, fakeTypeDb({ 'POST /v1/signin': ok({}) }).fetcher).version()).rejects.toThrow(/no token/);
  });

  it('says it cannot reach a server that does not answer, without the password', async () => {
    const settings = typedbDevSettings({ TYPEDB_URL: 'http://admin:secret@typedb.test:8000' });
    const fetcher = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const failure = typedbDevServer(settings, fetcher).version();
    await expect(failure).rejects.toThrow('Could not reach the TypeDB server at http://typedb.test:8000: fetch failed');
    expect(fetcher.mock.calls[0]![0]).toBe('http://typedb.test:8000/v1/signin');
  });

  it('deletes the playground database when it is there, and leaves alone a server without one', async () => {
    const there = fakeTypeDb({ ...signedIn, 'GET /v1/databases/typedblite_playground': ok({}), 'DELETE /v1/databases/typedblite_playground': ok({}) });
    await typedbDevServer(SETTINGS, there.fetcher).reset();
    expect(there.asked).toEqual(['POST /v1/signin', 'GET /v1/databases/typedblite_playground', 'DELETE /v1/databases/typedblite_playground']);

    const missing = fakeTypeDb({ ...signedIn, 'GET /v1/databases/typedblite_playground': ok({}, 404) });
    await typedbDevServer(SETTINGS, missing.fetcher).reset();
    expect(missing.asked).toEqual(['POST /v1/signin', 'GET /v1/databases/typedblite_playground']);
  });

  it('says so when the server will not delete it', async () => {
    const refused = fakeTypeDb({ ...signedIn, 'GET /v1/databases/typedblite_playground': ok({}), 'DELETE /v1/databases/typedblite_playground': ok({}, 400) });
    await expect(typedbDevServer(SETTINGS, refused.fetcher).reset()).rejects.toThrow(/would not delete 'typedblite_playground' \(HTTP 400\)/);
  });
});

/** The middleware behind a real HTTP server, as `astro dev` mounts it, with anything else answered 404. */
async function serve(server: TypeDbDevServer, settings: TypeDbDevSettings = SETTINGS): Promise<{ base: string; close: () => Promise<void> }> {
  const middleware = typedbDevMiddleware(settings, server);
  const http: Server = createServer((request, response) => middleware(request, response, () => response.writeHead(404).end('next')));
  await new Promise<void>((done) => http.listen(0, '127.0.0.1', done));
  const address = http.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((done) => {
        http.closeAllConnections();
        http.close(() => done());
      }),
  };
}

const engine = (overrides: Partial<AsyncEngine> = {}): AsyncEngine => ({
  define: async () => ({ diagnostics: [] }),
  execute: async () => ({ rows: [], diagnostics: [] }),
  query: async () => ({ rows: [{ n: { toString: () => 'Ann' } }], diagnostics: [] }),
  close: async () => undefined,
  ...overrides,
});

const stub = (overrides: Partial<TypeDbDevServer> = {}): TypeDbDevServer => ({
  version: async () => '3.10.4',
  reset: async () => undefined,
  open: async () => engine(),
  ...overrides,
});

const post = (base: string, body: unknown, headers: Record<string, string> = { 'content-type': 'application/json' }) =>
  fetch(`${base}/__typedb/run`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

describe('the middleware', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await close?.();
    close = undefined;
  });
  const start = async (server: TypeDbDevServer, settings?: TypeDbDevSettings): Promise<string> => {
    const served = await serve(server, settings);
    close = served.close;
    return served.base;
  };

  it('answers the status of a server that is up', async () => {
    const base = await start(stub());
    expect(await (await fetch(`${base}/__typedb/status`)).json()).toEqual({
      available: true,
      address: 'http://localhost:8000',
      version: '3.10.4',
      database: 'typedblite_playground',
    });
  });

  it('answers why a server cannot be used', async () => {
    const down = await start(stub({ version: async () => Promise.reject(new Error('Could not reach it')) }));
    expect(await (await fetch(`${down}/__typedb/status`)).json()).toEqual({ available: false, address: 'http://localhost:8000', reason: 'Could not reach it' });
  });

  it("never offers the data store's database, and never runs on it", async () => {
    const version = vi.fn(async () => '3.10.4');
    const open = vi.fn(async () => engine());
    const base = await start(stub({ version, open }), typedbDevSettings({ TYPEDB_PLAYGROUND_DATABASE: 'typedblite_dev' }));
    const status = (await (await fetch(`${base}/__typedb/status`)).json()) as { available: boolean; reason: string };
    expect(status.available).toBe(false);
    expect(status.reason).toMatch(/data store/);
    const run = (await (await post(base, { source: SCHEMA })).json()) as { error: { message: string } };
    expect(run.error.message).toMatch(/data store/);
    expect(version).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('runs a program on a fresh database and answers what the page draws', async () => {
    const order: string[] = [];
    const base = await start(
      stub({
        reset: async () => void order.push('reset'),
        open: async () => (order.push('open'), engine()),
      }),
    );
    const response = await post(base, { source: `${SCHEMA}\nmatch $p isa person, has name $n; select $n;` });
    expect(response.status).toBe(200);
    const result = (await response.json()) as { steps: { kind: string; rows: string[][] }[] };
    expect(result.steps.map((s) => s.kind)).toEqual(['define', 'read']);
    expect(result.steps[1]!.rows).toEqual([['Ann']]);
    expect(order).toEqual(['reset', 'open']);
  });

  it('runs one program at a time: the second waits for the first to close', async () => {
    const events: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    let opened = 0;
    const base = await start(
      stub({
        open: async () => {
          const n = (opened += 1);
          events.push(`open ${n}`);
          return engine({
            query: async () => {
              if (n === 1) await held;
              return { rows: [], diagnostics: [] };
            },
            close: async () => void events.push(`close ${n}`),
          });
        },
      }),
    );
    const first = post(base, { source: 'match $x isa y;' });
    await vi.waitFor(() => expect(events).toEqual(['open 1']));
    const second = post(base, { source: 'match $x isa y;' });
    await new Promise((done) => setTimeout(done, 50));
    expect(events).toEqual(['open 1']);
    release();
    await Promise.all([first, second]);
    expect(events).toEqual(['open 1', 'close 1', 'open 2', 'close 2']);
  });

  it('answers a server it cannot reach as the run’s error, and runs the next one', async () => {
    let fail = true;
    const base = await start(
      stub({
        reset: async () => {
          if (fail) throw new Error('Could not reach the TypeDB server');
        },
      }),
    );
    expect(await (await post(base, { source: SCHEMA })).json()).toEqual({ steps: [], error: { message: 'Could not reach the TypeDB server' } });
    fail = false;
    const next = (await (await post(base, { source: SCHEMA })).json()) as { steps: unknown[] };
    expect(next.steps).toHaveLength(1);
  });

  it('refuses what is not a program sent by its own page', async () => {
    const open = vi.fn(async () => engine());
    const base = await start(stub({ open }));
    expect((await fetch(`${base}/__typedb/run`)).status).toBe(405);
    expect((await fetch(`${base}/__typedb/status`, { method: 'POST' })).status).toBe(405);
    expect((await post(base, '{"source":"x"}', { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await post(base, { source: 'x' }, { 'content-type': 'application/json', origin: 'https://elsewhere.example' })).status).toBe(403);
    expect((await post(base, { source: 'x' }, { 'content-type': 'application/json', origin: 'not a url' })).status).toBe(403);
    expect((await post(base, '{not json')).status).toBe(400);
    expect((await post(base, { program: 'x' })).status).toBe(400);
    expect((await post(base, 'null')).status).toBe(400);
    expect(open).not.toHaveBeenCalled();
  });

  it('takes a program from its own origin', async () => {
    const base = await start(stub());
    const response = await post(base, { source: SCHEMA }, { 'content-type': 'application/json', origin: base });
    expect(response.status).toBe(200);
  });

  it('refuses a program too long to be typed', async () => {
    const base = await start(stub());
    const response = await post(base, { source: 'x'.repeat(MAX_PROGRAM_BYTES + 1) }).catch(() => undefined);
    // The server answers 413 and stops reading; a client still sending may see the connection end instead.
    if (response) expect(response.status).toBe(413);
  });

  it('passes every other request on', async () => {
    const base = await start(stub());
    expect(await (await fetch(`${base}/playground/`)).text()).toBe('next');
    expect(await (await fetch(`${base}/__typedb/other`)).text()).toBe('next');
  });
});

/**
 * The real thing, when a TypeDB server is there: `TYPEDB_URL=http://localhost:8000 npx vitest run test/typedb-dev.test.ts`
 * after `npm run dev:typedb`. It deletes and makes again `typedblite_playground` (or `TYPEDB_PLAYGROUND_DATABASE`).
 */
describe.skipIf(!process.env['TYPEDB_URL'])('on a TypeDB server', () => {
  it('runs a program from an empty database each time, and stops at a key TypeDB refuses', async () => {
    const settings = typedbDevSettings(process.env);
    const { base, close } = await serve(typedbDevServer(settings), settings);
    try {
      const status = (await (await fetch(`${base}/__typedb/status`)).json()) as { available: boolean };
      expect(status.available).toBe(true);
      const program = `${SCHEMA}
insert $a isa person, has name "Ann";
end;
match $p isa person, has name $n; select $n;
end;
insert $b isa person, has name "Ann";`;
      for (let run = 0; run < 2; run += 1) {
        const result = (await (await post(base, { source: program })).json()) as {
          steps: { kind: string; rows: string[][]; error?: { message: string; line: number } }[];
        };
        expect(result.steps.map((s) => s.kind)).toEqual(['define', 'write', 'read', 'write']);
        expect(result.steps[2]!.rows).toEqual([['Ann']]);
        expect(result.steps[3]!.error?.message).toMatch(/CNT9/);
        expect(result.steps[3]!.error?.line).toBe(6);
      }
    } finally {
      await close();
    }
  }, 60_000);
});
