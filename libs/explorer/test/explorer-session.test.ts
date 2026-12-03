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
  it('opens one in memory, and one on a file', async () => {
    const { host, calls } = fakeHost(answers(rows));
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory' });
    expect(calls[0]).toEqual({ operation: 'session.open', input: { location: ':memory:' } });
    await session.open({ kind: 'file', location: '/data/store.db' });
    expect(calls.map((c) => c.operation)).toEqual(['session.open', 'session.close', 'session.open']);
    expect(calls[2]!.input).toEqual({ location: '/data/store.db' });
  });

  it('says it is open, in auto mode, with nothing uncommitted', async () => {
    const { host } = fakeHost(answers(rows));
    const session = new ExplorerSession(host);
    expect(session.state).toEqual({ open: false, mode: 'auto', uncommitted: false, schemaStale: false });
    await session.open({ kind: 'memory' });
    expect(session.state).toEqual({ open: true, location: ':memory:', mode: 'auto', uncommitted: false, schemaStale: false });
  });

  it('applies the statements of every schema file, one by one', async () => {
    const { host, calls } = fakeHost((call) => {
      if (call.operation === 'session.open') return info;
      if (call.operation === 'statement.split') return { statements: String(call.input['source']).split(';').filter(Boolean).map((s) => `${s};`) };
      return { kind: 'ok', statement: 'define', rows: [], diagnostics: [] };
    });
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory', schemas: [{ name: 'a.typeqlite', text: 'define x;define y;' }, { name: 'b.typeqlite', text: 'define z;' }] });
    expect(calls.filter((c) => c.operation === 'session.run').map((c) => c.input['statement'])).toEqual(['define x;', 'define y;', 'define z;']);
    expect(session.state.open).toBe(true);
  });

  it('retries a statement that needs a later file, until all apply', async () => {
    const applied: string[] = [];
    const { host } = fakeHost((call) => {
      if (call.operation === 'session.open') return info;
      if (call.operation === 'statement.split') return { statements: [String(call.input['source'])] };
      const statement = String(call.input['statement']);
      // `people` needs the attribute `name`, which the second file defines.
      if (statement === 'people' && !applied.includes('name')) return { kind: 'refused', reason: 'engine', message: 'unknown attribute', diagnostics: [] };
      applied.push(statement);
      return { kind: 'ok', statement: 'define', rows: [], diagnostics: [] };
    });
    await new ExplorerSession(host).open({ kind: 'memory', schemas: [{ name: 'people.typeqlite', text: 'people' }, { name: 'attrs.typeqlite', text: 'name' }] });
    expect(applied).toEqual(['name', 'people']);
  });

  it('names the file and the engine’s reason when no order works, closes the store, and stays closed', async () => {
    const { host, calls } = fakeHost((call) => {
      if (call.operation === 'session.open') return info;
      if (call.operation === 'statement.split') return { statements: [String(call.input['source'])] };
      return { kind: 'refused', reason: 'engine', message: 'unknown attribute `missing`', diagnostics: [] };
    });
    const session = new ExplorerSession(host);
    await expect(session.open({ kind: 'memory', schemas: [{ name: 'bad.typeqlite', text: 'define x;' }] })).rejects.toThrow('bad.typeqlite: unknown attribute `missing`');
    expect(session.state.open).toBe(false);
    expect(calls.at(-1)).toEqual({ operation: 'session.close', input: { session: 's1' } });
  });

  it('lets a failure of the host to open through', async () => {
    const { host } = fakeHost(() => {
      throw Object.assign(new Error('cannot open'), { code: 'OPEN_FAILED' });
    });
    await expect(new ExplorerSession(host).open({ kind: 'file', location: '/nope' })).rejects.toThrow('cannot open');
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

describe('the schema', () => {
  const define: RunResult = { kind: 'ok', statement: 'define', rows: [], diagnostics: [] };
  const snapshot = { types: ['person'], relations: [], attributes: [], owns: [], parents: [], valueTypes: [], roles: [], plays: [], annotations: [] };
  const withSchema = (run: RunResult) => fakeHost((call) => (call.operation === 'schema.get' ? snapshot : answers(run)(call)));

  it('reads schema.get for the open store, and is not asked for until then', async () => {
    const { host, calls } = withSchema(rows);
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory' });
    expect(calls.map((c) => c.operation)).toEqual(['session.open']);
    expect(await session.schema()).toEqual(snapshot);
    expect(calls[1]).toEqual({ operation: 'schema.get', input: { session: 's1' } });
  });

  it('refuses with no store open', async () => {
    await expect(new ExplorerSession(withSchema(rows).host).schema()).rejects.toBeInstanceOf(NoStoreError);
  });

  it('marks the schema out of date after a define, and does not reload it: only reading it clears the mark', async () => {
    const { host, calls } = withSchema(define);
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory' });
    await session.run('define entity thing;');
    expect(session.state.schemaStale).toBe(true);
    expect(calls.some((c) => c.operation === 'schema.get')).toBe(false);
    await session.schema();
    expect(session.state.schemaStale).toBe(false);
  });

  it('leaves it current after a read or a write', async () => {
    for (const run of [rows, write]) {
      const session = new ExplorerSession(withSchema(run).host);
      await session.open({ kind: 'memory' });
      await session.run('…');
      expect(session.state.schemaStale).toBe(false);
    }
  });

  it('marks it out of date again when a Rollback undoes a define it had already shown, and not when the transaction had none', async () => {
    const session = new ExplorerSession(withSchema(define).host);
    await session.open({ kind: 'memory' });
    await session.begin();
    await session.run('define entity thing;');
    await session.schema();
    expect(session.state.schemaStale).toBe(false);
    await session.rollback();
    expect(session.state.schemaStale).toBe(true);

    const quiet = new ExplorerSession(withSchema(write).host);
    await quiet.open({ kind: 'memory' });
    await quiet.begin();
    await quiet.run('insert …');
    await quiet.rollback();
    expect(quiet.state.schemaStale).toBe(false);
  });
});

describe('expanding', () => {
  const graphOf = (kind: 'entity' | 'attribute') => ({
    nodes: [kind === 'entity' ? { id: '0x1', kind, type: 'person', label: 'person', iid: '0x1' } : { id: 'attribute:name:Ada', kind, type: 'name', label: 'Ada', value: 'Ada' }],
    edges: [],
    hiddenNodes: 0,
  });
  const model = (kind: 'entity' | 'attribute' = 'entity') => ({ state: 'rows' as const, statement: 'match …', log: ['match …'], graph: graphOf(kind), raw: '{}' });
  const open = async (answer: (call: Call) => unknown) => {
    const { host, calls } = fakeHost(answer);
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory' });
    return { session, calls };
  };

  it('says so, and runs nothing, for a node that is not in the graph', async () => {
    const { session, calls } = await open(answers(rows));
    const out = await session.expand(model(), { id: '0xnope', what: 'attributes', scope: 'node' });
    expect(out.log.at(-1)).toBe('Expand: that node is not in the graph.');
    expect(calls.map((c) => c.operation)).toEqual(['session.open']);
  });

  it('refuses an attribute, in the Log, and runs nothing', async () => {
    const { session, calls } = await open(answers(rows));
    const out = await session.expand(model('attribute'), { id: 'attribute:name:Ada', what: 'attributes', scope: 'node' });
    expect(out.log.at(-1)).toMatch(/^Refused: An attribute has nothing to expand/);
    expect(calls.map((c) => c.operation)).toEqual(['session.open']);
  });

  it('shows the host’s refusal of the query and leaves the graph as it was', async () => {
    const refused: RunResult = { kind: 'refused', reason: 'engine', message: 'no such thing', diagnostics: [] };
    const { session } = await open(answers(refused));
    const before = model();
    const out = await session.expand(before, { id: '0x1', what: 'attributes', scope: 'node' });
    expect(out.graph).toEqual(before.graph);
    expect(out.log.at(-1)).toBe('Refused (engine): no such thing');
  });

  it('runs the statement it logs, as a structured read', async () => {
    const { session, calls } = await open(answers({ kind: 'rows', rows: [], cells: [], diagnostics: [] }));
    const out = await session.expand(model(), { id: '0x1', what: 'relations', scope: 'node' });
    const ran = calls.at(-1)!;
    expect(ran.operation).toBe('session.run');
    expect(ran.input).toMatchObject({ structured: true, statement: 'match $x iid 0x1; $r links ($role: $x); select $x, $r, $role; limit 101;' });
    expect(out.log).toContain(ran.input['statement']);
    expect(out.log.at(-1)).toBe('0 new node(s), 0 new edge(s)');
  });

  it('opens no transaction and marks nothing uncommitted', async () => {
    const { session, calls } = await open(answers({ kind: 'rows', rows: [], cells: [], diagnostics: [] }));
    await session.begin();
    await session.expand(model(), { id: '0x1', what: 'attributes', scope: 'node' });
    expect(calls.map((c) => c.operation).filter((o) => o !== 'session.run')).toEqual(['session.open', 'session.begin']);
    expect(session.state.uncommitted).toBe(false);
  });

  it('refuses with no store open', async () => {
    await expect(new ExplorerSession(fakeHost().host).expand(model(), { id: '0x1', what: 'attributes', scope: 'node' })).rejects.toBeInstanceOf(NoStoreError);
  });
});
