import type { RunResult } from './run.js';

/**
 * The page's side of "Run on: TypeDB server": the dev server runs the program on a real TypeDB and answers what the
 * in-browser engine would have (`dev/typedb-dev.ts`). Only `astro dev` has that server, and only it gives the page the
 * endpoint (`data-typedb` on the playground's element), so the built site never asks.
 */

/** What `GET <endpoint>/status` answers. */
export interface TypeDbStatus {
  readonly available: boolean;
  /** The server's address, without a user or password. */
  readonly address: string;
  readonly version?: string;
  /** The database every run deletes and makes again. */
  readonly database?: string;
  /** Why the server cannot be used, when it cannot. */
  readonly reason?: string;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
const globalFetch: Fetch = (url, init) => fetch(url, init);

/** Ask the dev server about its TypeDB. `undefined` when there is no answer worth showing: no endpoint, or no server. */
export async function probeTypeDb(endpoint: string, fetcher: Fetch = globalFetch): Promise<TypeDbStatus | undefined> {
  try {
    const response = await fetcher(`${endpoint}/status`, { cache: 'no-store' });
    if (!response.ok) return undefined;
    const status = (await response.json()) as Partial<TypeDbStatus> | null;
    if (typeof status?.available !== 'boolean' || typeof status.address !== 'string') return undefined;
    return status as TypeDbStatus;
  } catch {
    return undefined;
  }
}

/**
 * A TypeDB run is many HTTP calls (a delete, a create, one per statement), and a schema transaction on TypeDB takes far
 * longer than one on SQLite, so it gets longer than the worker's 10 s.
 */
export const TYPEDB_TIMEOUT_MS = 60_000;

/**
 * Runs programs on the dev server's TypeDB, one at a time, as `Runner` does in the worker.
 *
 * Stop, or the time running out, ends the wait for the answer; the server may still finish the run, and the next
 * one waits for it there.
 */
export class TypeDbRunner {
  private pending: AbortController | undefined;

  public constructor(
    private readonly endpoint: string,
    private readonly fetcher: Fetch = globalFetch,
    private readonly timeoutMs: number = TYPEDB_TIMEOUT_MS,
  ) {}

  public get running(): boolean {
    return this.pending !== undefined;
  }

  public async run(source: string): Promise<RunResult> {
    if (this.pending) throw new Error('A run is already in progress.');
    const controller = new AbortController();
    this.pending = controller;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    try {
      const response = await this.fetcher(`${this.endpoint}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source }),
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as { readonly steps?: unknown; readonly error?: unknown } | null;
      if (!response.ok || !Array.isArray(body?.steps)) {
        const said = typeof body?.error === 'string' ? `: ${body.error}` : '.';
        return { steps: [], error: { message: `The dev server would not run the program (HTTP ${response.status})${said}` } };
      }
      return body as RunResult;
    } catch (error) {
      if (controller.signal.aborted) {
        return { steps: [], error: { message: timedOut ? `Stopped: the run took longer than ${this.timeoutMs / 1000} s.` : 'Stopped.' } };
      }
      const reason = error instanceof Error ? error.message : String(error);
      return { steps: [], error: { message: `Could not reach the dev server: ${reason}` } };
    } finally {
      clearTimeout(timer);
      this.pending = undefined;
    }
  }

  /** Ends the current run's wait, if any, as the user's stop. */
  public stop(): void {
    this.pending?.abort();
  }
}
