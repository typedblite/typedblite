import { describe, expect, it, vi } from 'vitest';

import { DataStoreClient } from '../src/data-store/data-store-client';
import { HostRequestError, HostUnavailableError, type SidecarLike } from '../src/host/host-client';
import type { NodeProbe } from '../src/host/probe-node';

type Request = { operation: string; input?: Record<string, unknown> };

function fakeProcess(answer: (request: Request) => unknown = () => ({ status: 'success', data: {} })) {
  const state = { started: 0, stopped: 0, requests: [] as Request[], dead: false };
  const client: SidecarLike = {
    start: () => void (state.started += 1),
    stop: async () => void (state.stopped += 1),
    request: async (request) => {
      state.requests.push(request);
      if (state.dead) throw new Error('the sidecar exited');
      return answer(request) as never;
    },
  };
  return { state, client };
}

function make(options: { configured?: string; probe?: (command: string) => Promise<NodeProbe>; answer?: (r: Request) => unknown } = {}) {
  const made: ReturnType<typeof fakeProcess>[] = [];
  const created: { command: string; args: readonly string[] }[] = [];
  const probe = vi.fn(options.probe ?? (async () => ({ ok: true, version: '24.0.0' }) as NodeProbe));
  const store = new DataStoreClient({
    binaryPath: () => '/ext/out/data-store/main.mjs',
    configuredNode: () => options.configured,
    probe,
    createClient: (clientOptions) => {
      created.push(clientOptions);
      const one = fakeProcess(options.answer);
      made.push(one);
      return one.client;
    },
  });
  return { store, probe, created, made };
}

describe('starting', () => {
  it('starts nothing until the first request', async () => {
    const { store, created, probe } = make();
    expect(created).toHaveLength(0);
    expect(probe).not.toHaveBeenCalled();
    await store.request('/work/a', 'graph.list');
    expect(created).toHaveLength(1);
  });

  it('runs the binary as a sidecar over the project root it was asked for, with the node on PATH', async () => {
    const { store, created, probe } = make();
    await store.request('/work/a', 'graph.list');
    expect(probe).toHaveBeenCalledWith('node');
    expect(created[0]).toEqual({ command: 'node', args: ['/ext/out/data-store/main.mjs', '--sidecar', '--root', '/work/a'] });
  });

  it('runs it with the configured node', async () => {
    const { store, created } = make({ configured: ' /opt/node22/bin/node ' });
    await store.request('/work/a', 'graph.list');
    expect(created[0]?.command).toBe('/opt/node22/bin/node');
  });

  it('starts one process per root, and reuses it', async () => {
    const { store, created } = make();
    await store.request('/work/a', 'graph.list');
    await store.request('/work/a', 'graph.list');
    await store.request('/work/b', 'graph.list');
    expect(created.map((c) => c.args[3])).toEqual(['/work/a', '/work/b']);
  });

  it('starts one process when two requests for a root arrive together', async () => {
    const { store, created } = make();
    await Promise.all([store.request('/work/a', 'graph.list'), store.request('/work/a', 'graph.list')]);
    expect(created).toHaveLength(1);
  });

  it('says what to fix when no suitable node is found, and starts nothing', async () => {
    const { store, created } = make({ probe: async () => ({ ok: false, reason: 'node is too old' }) });
    await expect(store.request('/work/a', 'graph.list')).rejects.toThrow(/node is too old.*data store needs Node.*typedblite\.host\.node/s);
    expect(created).toHaveLength(0);
  });

  it('names the setting to fix when the node came from it', async () => {
    const { store } = make({ configured: '/bad/node', probe: async () => ({ ok: false, reason: 'not found' }) });
    await expect(store.request('/work/a', 'x')).rejects.toThrow(/Fix the 'typedblite\.host\.node' setting/);
  });
});

describe('answering', () => {
  it('returns a failed envelope instead of throwing, and `call` throws it with the data store’s code', async () => {
    const answer = () => ({ status: 'error', error: { code: 'no-workspace', message: 'not a project' } });
    const { store } = make({ answer });
    expect((await store.request('/work/a', 'x')).status).toBe('error');
    await expect(store.call('/work/a', 'x')).rejects.toMatchObject({ code: 'no-workspace', message: 'not a project', operation: 'x' });
    await expect(store.call('/work/a', 'x')).rejects.toBeInstanceOf(HostRequestError);
  });

  it('gives the data of a success, and falls back to a generic code', async () => {
    const { store } = make({ answer: (r) => (r.operation === 'ok' ? { status: 'success', data: { n: 1 } } : { status: 'error' }) });
    expect(await store.call('/work/a', 'ok')).toEqual({ n: 1 });
    await expect(store.call('/work/a', 'bad')).rejects.toMatchObject({ code: 'HANDLER_FAILURE', message: 'bad did not succeed' });
  });

  it('forgets a process that died, and the next request starts a new one', async () => {
    const { store, made, created } = make();
    await store.request('/work/a', 'x');
    made[0]!.state.dead = true;
    await expect(store.request('/work/a', 'x')).rejects.toBeInstanceOf(HostUnavailableError);
    expect(made[0]!.state.stopped).toBe(1);
    await store.request('/work/a', 'x');
    expect(created).toHaveLength(2);
  });
});

describe('stopping', () => {
  it('ends every process, and a later request starts another', async () => {
    const { store, made, created } = make();
    await store.request('/work/a', 'x');
    await store.request('/work/b', 'x');
    await store.stop();
    expect(made.map((m) => m.state.stopped)).toEqual([1, 1]);
    await store.request('/work/a', 'x');
    expect(created).toHaveLength(3);
    store.dispose();
  });
});
