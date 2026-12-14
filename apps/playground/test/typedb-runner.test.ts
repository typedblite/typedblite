import { describe, expect, it, vi } from 'vitest';

import { probeTypeDb, TYPEDB_TIMEOUT_MS, TypeDbRunner } from '../src/typedb-runner';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('asking the dev server about its TypeDB', () => {
  it('answers what the server says', async () => {
    const status = { available: true, address: 'http://localhost:8000', version: '3.10.4', database: 'typedblite_playground' };
    const fetcher = vi.fn(async () => json(status));
    expect(await probeTypeDb('/__typedb', fetcher)).toEqual(status);
    expect(fetcher).toHaveBeenCalledWith('/__typedb/status', { cache: 'no-store' });
  });

  it('answers a server that is down, with the reason', async () => {
    const status = { available: false, address: 'http://localhost:8000', reason: 'Could not reach it' };
    expect(await probeTypeDb('/__typedb', async () => json(status))).toEqual(status);
  });

  it('answers nothing when there is no dev server to ask', async () => {
    expect(await probeTypeDb('/__typedb', async () => new Response('not found', { status: 404 }))).toBeUndefined();
    expect(await probeTypeDb('/__typedb', async () => new Response('<html>', { status: 200 }))).toBeUndefined();
    expect(await probeTypeDb('/__typedb', async () => json({ available: 'yes' }))).toBeUndefined();
    expect(await probeTypeDb('/__typedb', async () => json(null))).toBeUndefined();
    expect(
      await probeTypeDb('/__typedb', async () => {
        throw new TypeError('Failed to fetch');
      }),
    ).toBeUndefined();
  });
});

const RESULT = { steps: [{ kind: 'read', line: 1, text: 'match', columns: ['n'], rows: [['Ann']], omitted: 0, documents: [], notes: [] }] };

describe('running on the dev server', () => {
  it('posts the program as JSON and answers the result', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => json(RESULT));
    const runner = new TypeDbRunner('/__typedb', fetcher);
    expect(await runner.run('match $x isa y;')).toEqual(RESULT);
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe('/__typedb/run');
    expect(init).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"source":"match $x isa y;"}' });
    expect(runner.running).toBe(false);
  });

  it('says why the dev server refused the program', async () => {
    const refused = await new TypeDbRunner('/__typedb', async () => json({ error: 'Send the program as JSON.' }, 415)).run('x');
    expect(refused).toEqual({ steps: [], error: { message: 'The dev server would not run the program (HTTP 415): Send the program as JSON.' } });
    const unreadable = await new TypeDbRunner('/__typedb', async () => new Response('<html>', { status: 500 })).run('x');
    expect(unreadable.error?.message).toBe('The dev server would not run the program (HTTP 500).');
  });

  it('says it cannot reach the dev server', async () => {
    const runner = new TypeDbRunner('/__typedb', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await runner.run('x')).toEqual({ steps: [], error: { message: 'Could not reach the dev server: Failed to fetch' } });
  });

  /** A fetch that answers only when it is aborted, as a server that is still running would. */
  const hanging = (_url: string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));

  it("stops waiting at the user's stop, and takes one run at a time", async () => {
    const runner = new TypeDbRunner('/__typedb', hanging);
    const run = runner.run('x');
    expect(runner.running).toBe(true);
    await expect(runner.run('y')).rejects.toThrow(/already in progress/);
    runner.stop();
    expect(await run).toEqual({ steps: [], error: { message: 'Stopped.' } });
    expect(runner.running).toBe(false);
    runner.stop();
  });

  it('stops waiting when the run takes too long', async () => {
    vi.useFakeTimers();
    try {
      const runner = new TypeDbRunner('/__typedb', hanging);
      const run = runner.run('x');
      await vi.advanceTimersByTimeAsync(TYPEDB_TIMEOUT_MS);
      expect(await run).toEqual({ steps: [], error: { message: `Stopped: the run took longer than ${TYPEDB_TIMEOUT_MS / 1000} s.` } });
    } finally {
      vi.useRealTimers();
    }
  });
});
