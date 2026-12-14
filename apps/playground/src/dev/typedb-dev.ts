import type { IncomingMessage, ServerResponse } from 'node:http';
import { TypeDBServerEngine } from '@typedblite/typedb-server';

import { runProgramAsync, type AsyncEngine, type RunResult } from '../run.js';
import type { TypeDbStatus } from '../typedb-runner.js';

/**
 * The playground's "Run on: TypeDB server" choice, on the dev server's side: `astro dev` mounts this
 * (`apps/website/src/integrations/typedb-dev.mjs`), and the page finds it at `/__typedb` only there. The built site has
 * no server, so it never offers the choice.
 *
 * 🔴 **The TypeDB login stays here.** The page sends a program and gets back what the in-browser engine would have
 * answered, drawn the same way (`runProgramAsync`); it never sees the server's address in a request, the user or the
 * password, and it cannot send TypeDB anything but a whole program.
 *
 * 🔴 **Each run deletes the playground's database and makes it again**, so a run starts from nothing, as it does in the
 * browser, and a shared link reproduces what its sender saw. That is why the database is one of its own
 * (`typedblite_playground`), and why a name equal to the data store's (`TYPEDB_DATABASE`, `typedblite_dev`) is refused:
 * the playground would delete the data store's stores on every run. Runs go one at a time, since they share it.
 */

export const TYPEDB_DEV_PATH = '/__typedb';

/** Where the server is, as whom, and the database the playground deletes and makes again on every run. */
export interface TypeDbDevSettings {
  readonly address: string;
  readonly username: string;
  readonly password: string;
  readonly database: string;
  /** Why the settings cannot be used, when they cannot. */
  readonly refused?: string;
}

/**
 * The settings from the environment: `TYPEDB_URL` (`http://localhost:8000`, where `npm run dev:typedb` puts TypeDB),
 * `TYPEDB_USERNAME` (`admin`), `TYPEDB_PASSWORD` (`password`) and `TYPEDB_PLAYGROUND_DATABASE`
 * (`typedblite_playground`), the names `tools/dev-typedb.mjs` uses.
 */
export function typedbDevSettings(env: Readonly<Record<string, string | undefined>>): TypeDbDevSettings {
  const settings = {
    address: (env['TYPEDB_URL'] ?? 'http://localhost:8000').replace(/\/+$/, ''),
    username: env['TYPEDB_USERNAME'] ?? 'admin',
    password: env['TYPEDB_PASSWORD'] ?? 'password',
    database: env['TYPEDB_PLAYGROUND_DATABASE'] ?? 'typedblite_playground',
  };
  const dataStore = env['TYPEDB_DATABASE'] ?? 'typedblite_dev';
  if (settings.database === dataStore) {
    return {
      ...settings,
      refused:
        `The playground's database, '${settings.database}', is the data store's (TYPEDB_DATABASE), and the playground ` +
        'deletes its database on every run. Set TYPEDB_PLAYGROUND_DATABASE to a name of its own.',
    };
  }
  return settings;
}

/** The address without a user or password in it, or `undefined` when it is not a URL. */
function withoutCredentials(address: string): string | undefined {
  try {
    const url = new URL(address);
    url.username = '';
    url.password = '';
    return url.toString().replace(/\/+$/, '');
  } catch {
    return undefined;
  }
}

/** The address as the page and messages show it: never with a user or password. */
export function shownAddress(address: string): string {
  return withoutCredentials(address) ?? '(an address that is not a URL)';
}

/** What the middleware asks of the server: kept apart so a test can stand in for TypeDB. */
export interface TypeDbDevServer {
  /** The server's version. Throws when it cannot be reached or refuses the sign-in. */
  version(): Promise<string>;
  /** Delete the playground's database, if it is there. */
  reset(): Promise<void>;
  /** Make the playground's database, empty, and open it. */
  open(): Promise<AsyncEngine>;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** The real server: its HTTP API for the sign-in, the version and the delete, and the adapter for the program. */
export function typedbDevServer(settings: TypeDbDevSettings, fetcher: Fetch = (url, init) => fetch(url, init)): TypeDbDevServer {
  const where = shownAddress(settings.address);
  // `fetch` refuses a URL with a user or password in it, and would print them in its error.
  const origin = withoutCredentials(settings.address) ?? settings.address;

  async function call(method: string, path: string, token?: string, body?: unknown): Promise<Response> {
    try {
      return await fetcher(`${origin}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not reach the TypeDB server at ${where}: ${reason}`);
    }
  }

  async function signIn(): Promise<string> {
    const response = await call('POST', '/v1/signin', undefined, { username: settings.username, password: settings.password });
    if (!response.ok) throw new Error(`The TypeDB server at ${where} refused the sign-in (HTTP ${response.status}).`);
    const token = ((await response.json()) as { token?: unknown }).token;
    if (typeof token !== 'string') throw new Error(`The TypeDB server at ${where} accepted the sign-in but answered no token.`);
    return token;
  }

  return {
    async version() {
      const response = await call('GET', '/v1/version', await signIn());
      if (!response.ok) throw new Error(`The TypeDB server at ${where} answered HTTP ${response.status} for its version.`);
      const { version } = (await response.json()) as { version?: unknown };
      return typeof version === 'string' ? version : 'unknown';
    },
    async reset() {
      // 🔴 Asked first: TypeDB 3.10.4 answers a delete of a database it does not have with 400 (`DBD1`), not 404, and a
      // 400 is also what it answers for a delete it refuses. `GET` answers 404 for a missing one (as the adapter reads it).
      const token = await signIn();
      const path = `/v1/databases/${encodeURIComponent(settings.database)}`;
      const exists = await call('GET', path, token);
      if (exists.status === 404) return;
      const response = await call('DELETE', path, token);
      if (!response.ok) {
        throw new Error(`The TypeDB server at ${where} would not delete '${settings.database}' (HTTP ${response.status}).`);
      }
    },
    open: () =>
      TypeDBServerEngine.connect({
        address: settings.address,
        database: settings.database,
        username: settings.username,
        password: settings.password,
        createDatabase: 'if-missing',
        requestTimeoutMs: 30_000,
      }),
  };
}

/** The most a program may be: far beyond what a person types, short of what would hold the dev server up. */
export const MAX_PROGRAM_BYTES = 1_000_000;

type Next = (error?: unknown) => void;

const json = (response: ServerResponse, status: number, body: unknown): void => {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(body));
};

function readBody(request: IncomingMessage): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_PROGRAM_BYTES) {
        resolve(undefined);
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

/**
 * A page on another origin can make the browser POST here. JSON is not a type a form can send, so such a request is
 * preflighted, and an `Origin` that is not this server's is refused outright.
 */
function foreign(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  if (origin === undefined) return false;
  try {
    return new URL(origin).host !== request.headers.host;
  } catch {
    return true;
  }
}

/**
 * Connect-style middleware for `GET /__typedb/status` and `POST /__typedb/run` (`{ "source": "…" }`, answered with the
 * `RunResult` the page draws). Anything else goes to `next`.
 */
export function typedbDevMiddleware(
  settings: TypeDbDevSettings,
  server: TypeDbDevServer = typedbDevServer(settings),
): (request: IncomingMessage, response: ServerResponse, next: Next) => void {
  const address = shownAddress(settings.address);
  /** The run before this one, settled or not: runs share the database, so each waits for the last. */
  let last: Promise<unknown> = Promise.resolve();

  async function status(): Promise<TypeDbStatus> {
    if (settings.refused) return { available: false, address, reason: settings.refused };
    try {
      return { available: true, address, version: await server.version(), database: settings.database };
    } catch (error) {
      return { available: false, address, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  async function run(source: string): Promise<RunResult> {
    if (settings.refused) return { steps: [], error: { message: settings.refused } };
    const turn = last.then(() =>
      runProgramAsync(source, async () => {
        await server.reset();
        return server.open();
      }),
    );
    last = turn.catch(() => undefined);
    try {
      return await turn;
    } catch (error) {
      // The server could not be reached or would not make the database: nothing ran.
      return { steps: [], error: { message: error instanceof Error ? error.message : String(error) } };
    }
  }

  return (request, response, next) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    if (path !== `${TYPEDB_DEV_PATH}/status` && path !== `${TYPEDB_DEV_PATH}/run`) return next();
    void (async () => {
      if (path === `${TYPEDB_DEV_PATH}/status`) {
        if (request.method !== 'GET') return json(response, 405, { error: 'Use GET.' });
        return json(response, 200, await status());
      }
      if (request.method !== 'POST') return json(response, 405, { error: 'Use POST.' });
      if (foreign(request)) return json(response, 403, { error: 'Only the dev server’s own pages may run a program here.' });
      if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) {
        return json(response, 415, { error: 'Send the program as JSON: { "source": "…" }.' });
      }
      const text = await readBody(request);
      if (text === undefined) return json(response, 413, { error: `A program may be at most ${MAX_PROGRAM_BYTES} bytes.` });
      let source: unknown;
      try {
        source = (JSON.parse(text) as { source?: unknown } | null)?.source;
      } catch {
        source = undefined;
      }
      if (typeof source !== 'string') return json(response, 400, { error: 'Send the program as JSON: { "source": "…" }.' });
      return json(response, 200, await run(source));
    })().catch(next);
  };
}
