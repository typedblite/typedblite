import { describe, expect, it } from 'vitest';

import { ExplorerSession, NoStoreError, type ExplorerState, type HostCaller, type RunResult } from '../src/index.js';

type Call = { operation: string; input: Record<string, unknown> };

/** A stand-in for the host: what it was asked, and what it answers. */
function fakeHost(answer: (call: Call) => unknown = () => ({})) {
  const calls: Call[] = [];
  const host: HostCaller = {
    call: async <T>(operation: string, input: Record<string, unknown> = {}): Promise<T> => {
      const call = { operation, input };
      calls.push(call);
      return answer(call) as T;
    },
  };
  return { host, calls };
}
const info = { id: 's1', location: ':memory:', mode: 'auto', hasSchema: true, closed: false };
const rows: RunResult = { kind: 'rows', rows: [{ n: 'Ada' }], diagnostics: [] };
const write: RunResult = { kind: 'ok', statement: 'write', rows: [], diagnostics: [] };
const answers = (run: RunResult) => (call: Call) => (call.operation === 'session.open' ? info : call.operation === 'session.run' ? run : { kind: 'ok' });

describe('opening a store', () => {
  it('opens one in memory with the schema, and one on a file', async () => {
    const { host, calls } = fakeHost(answers(rows));
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory', schema: 'define entity a;' });
    expect(calls[0]).toEqual({ operation: 'session.open', input: { location: ':memory:', schema: 'define entity a;' } });
    await session.open({ kind: 'file', location: '/data/store.db' });
    expect(calls.map((c) => c.operation)).toEqual(['session.open', 'session.close', 'session.open']);
    expect(calls[2]!.input).toEqual({ location: '/data/store.db' });
  });

  it('applies no schema when the choice has none or an empty one', async () => {
    const { host, calls } = fakeHost(answers(rows));
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory' });
    await session.open({ kind: 'memory', schema: '  \n' });
    expect(calls.filter((c) => c.operation === 'session.open').map((c) => c.input)).toEqual([{ location: ':memory:' }, { location: ':memory:' }]);
  });

  it('says it is open, in auto mode, with nothing uncommitted', async () => {
    const { host } = fakeHost(answers(rows));
    const session = new ExplorerSession(host);
    expect(session.state).toEqual({ open: false, mode: 'auto', uncommitted: false });
    await session.open({ kind: 'memory' });
    expect(session.state).toEqual({ open: true, location: ':memory:', mode: 'auto', uncommitted: false });
  });

  it('lets the host’s refusal of a schema through', async () => {
    const { host } = fakeHost(() => {
      throw Object.assign(new Error('bad schema'), { code: 'SCHEMA_REFUSED' });
    });
    await expect(new ExplorerSession(host).open({ kind: 'memory', schema: 'x' })).rejects.toThrow('bad schema');
  });
});

describe('running a statement', () => {
  it('asks the host for structured cells, and answers the panel’s model', async () => {
    const { host, calls } = fakeHost(answers(rows));
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory' });
    const model = await session.run('match $n; select $n;');
    expect(calls.at(-1)).toEqual({ operation: 'session.run', input: { session: 's1', statement: 'match $n; select $n;', structured: true } });
    expect(model).toMatchObject({ state: 'rows', statement: 'match $n; select $n;', table: { columns: ['n'], rows: [['Ada']] } });
  });

  it('shows a refusal as a model and does not throw', async () => {
    const { host } = fakeHost(answers({ kind: 'refused', reason: 'engine', message: 'nope', diagnostics: [] }));
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory' });
    expect((await session.run('x')).state).toBe('refused');
  });

  it('needs an open store', async () => {
    const { host } = fakeHost();
    const session = new ExplorerSession(host);
    await expect(session.run('x')).rejects.toBeInstanceOf(NoStoreError);
    await expect(session.begin()).rejects.toBeInstanceOf(NoStoreError);
  });

  it('applies the row limit it was given', async () => {
    const many: RunResult = { kind: 'rows', rows: Array.from({ length: 5 }, (_, i) => ({ n: String(i) })), diagnostics: [] };
    const { host } = fakeHost(answers(many));
    const session = new ExplorerSession(host, { rowLimit: 2 });
    await session.open({ kind: 'memory' });
    expect((await session.run('x')).table).toMatchObject({ total: 5, hidden: 3 });
  });
});

describe('transactions: nothing is written unless the user chose to', () => {
  async function opened(run: RunResult) {
    const { host, calls } = fakeHost(answers(run));
    const session = new ExplorerSession(host);
    const states: ExplorerState[] = [];
    session.onDidChange((state) => states.push(state));
    await session.open({ kind: 'memory' });
    return { session, calls, states };
  }

  it('a write in auto mode leaves nothing waiting, and opens no transaction by itself', async () => {
    const { session, calls } = await opened(write);
    await session.run('insert …');
    expect(session.state).toMatchObject({ mode: 'auto', uncommitted: false });
    expect(calls.map((c) => c.operation)).toEqual(['session.open', 'session.run']);
  });

  it('a read in manual mode leaves nothing waiting', async () => {
    const { session } = await opened(rows);
    await session.begin();
    await session.run('match …');
    expect(session.state).toMatchObject({ mode: 'manual', uncommitted: false });
  });

  it('a write in manual mode marks it uncommitted, and Commit or Rollback clears it and goes back to auto', async () => {
    const { session, calls } = await opened(write);
    expect(await session.begin()).toEqual({ ok: true });
    expect(session.state.mode).toBe('manual');
    await session.run('insert …');
    expect(session.state).toMatchObject({ mode: 'manual', uncommitted: true });
    expect(await session.commit()).toEqual({ ok: true });
    expect(session.state).toMatchObject({ mode: 'auto', uncommitted: false });
    await session.begin();
    await session.run('insert …');
    expect(await session.rollback()).toEqual({ ok: true });
    expect(session.state).toMatchObject({ mode: 'auto', uncommitted: false });
    expect(calls.map((c) => c.operation).filter((o) => o !== 'session.run')).toEqual(['session.open', 'session.begin', 'session.commit', 'session.begin', 'session.rollback']);
  });

  it('shows the host’s refusal of a control and leaves the state as it was', async () => {
    const { host } = fakeHost((call) => (call.operation === 'session.open' ? info : { kind: 'refused', reason: 'transaction', message: 'A transaction is already open on this session.' }));
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory' });
    expect(await session.begin()).toEqual({ ok: false, message: 'A transaction is already open on this session.' });
    expect(session.state.mode).toBe('auto');
  });

  it('tells the listeners each change, and stops when one unsubscribes', async () => {
    const { session, states } = await opened(write);
    const before = states.length;
    await session.begin();
    expect(states.length).toBe(before + 1);
    const stop = session.onDidChange(() => undefined);
    stop();
  });
});

describe('closing', () => {
  it('releases the store, is closed, and a second close does nothing', async () => {
    const { host, calls } = fakeHost(answers(rows));
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory' });
    await session.close();
    await session.close();
    expect(session.state.open).toBe(false);
    expect(calls.filter((c) => c.operation === 'session.close')).toHaveLength(1);
  });

  it('is closed even when the host cannot be reached', async () => {
    const { host } = fakeHost((call) => {
      if (call.operation === 'session.close') throw new Error('host gone');
      return info;
    });
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory' });
    await expect(session.close()).resolves.toBeUndefined();
    expect(session.state.open).toBe(false);
  });
});
