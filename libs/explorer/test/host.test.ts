import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { createInterface } from 'node:readline';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ExplorerSession, statementAt, type HostCaller, type LocatedStatement } from '../src/index.js';

/**
 * The explorer over the real engine host (`apps/engine-host/dist/sidecar.cjs`, bundled by `nx run engine-host:test`'s sibling target):
 * the same bundle the extension ships, spoken to over the sidecar's JSON lines. The fakes in `explorer-session.test.ts` say what the
 * session does with answers; this says the answers are the ones the host gives.
 */
const SIDECAR = join(import.meta.dirname, '..', '..', '..', 'apps', 'engine-host', 'dist', 'sidecar.cjs');

let child: ChildProcessByStdio<Writable, Readable, null>;
let lines: AsyncIterator<string>;
const host: HostCaller = {
  call: async <T>(operation: string, input: Record<string, unknown> = {}): Promise<T> => {
    child.stdin.write(`${JSON.stringify({ operation, input })}\n`);
    const envelope = JSON.parse((await lines.next()).value as string) as { status: string; data?: T; error?: { code: string; message: string } };
    if (envelope.status !== 'success') throw Object.assign(new Error(envelope.error?.message ?? operation), { code: envelope.error?.code });
    return envelope.data as T;
  },
};
beforeAll(() => {
  child = spawn(process.execPath, [SIDECAR], { stdio: ['pipe', 'pipe', 'inherit'] });
  lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
});
afterAll(() => {
  child.stdin.end();
});

const SCHEMA = [{ name: 'people.typeqlite', text: 'define attribute name value string; entity person, owns name;' }];
const names = async (session: ExplorerSession): Promise<string[]> => {
  const model = await session.run('match $p isa person, has name $n; select $n;');
  return (model.table?.rows ?? []).map((row) => row[0]!).sort();
};

describe('the explorer over the real host', () => {
  it('runs a read and shows its Table, with a thing as its type and iid and an attribute as its value', async () => {
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory', schemas: SCHEMA });
    await session.run('insert $p isa person, has name "Ada";');
    const model = await session.run('match $p isa person, has name $n; select $p, $n;');
    expect(model.state).toBe('rows');
    expect(model.table?.columns.slice().sort()).toEqual(['n', 'p']);
    const person = model.table!.columns.indexOf('p');
    expect(model.table!.rows[0]![person]).toMatch(/^person 0x[0-9a-f]+$/);
    expect(model.table!.rows[0]![model.table!.columns.indexOf('n')]).toBe('Ada');
    await session.close();
  });

  it('shows a refusal as a model, and still runs the next statement', async () => {
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory', schemas: SCHEMA });
    const refused = await session.run('match $x isa nothing; select $x;');
    expect(refused.state).toBe('refused');
    expect(refused.log.at(-1)).toMatch(/^Refused \(engine\)/);
    expect((await session.run('match $p isa person; select $p;')).state).toBe('rows');
    await session.close();
  });

  it('a write in manual mode is gone after Rollback and present after Commit (invariant 3)', async () => {
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory', schemas: SCHEMA });
    expect(session.state.mode).toBe('auto');

    await session.begin();
    await session.run('insert $p isa person, has name "Rolled";');
    expect(session.state).toMatchObject({ mode: 'manual', uncommitted: true });
    expect(await names(session)).toEqual(['Rolled']);
    expect(await session.rollback()).toEqual({ ok: true });
    expect(await names(session)).toEqual([]);

    await session.begin();
    await session.run('insert $p isa person, has name "Kept";');
    expect(await session.commit()).toEqual({ ok: true });
    expect(session.state).toMatchObject({ mode: 'auto', uncommitted: false });
    expect(await names(session)).toEqual(['Kept']);
    await session.close();
  });

  it('applies a schema split across files, whichever order they come in', async () => {
    const session = new ExplorerSession(host);
    await session.open({
      kind: 'memory',
      schemas: [
        { name: 'people.typeqlite', text: 'define entity person, owns name;' },
        { name: 'attributes.typeqlite', text: 'define attribute name value string;' },
      ],
    });
    await session.run('insert $p isa person, has name "Ada";');
    expect(await names(session)).toEqual(['Ada']);
    await session.close();
  });

  it('refuses a schema the engine refuses, naming the file', async () => {
    const session = new ExplorerSession(host);
    await expect(session.open({ kind: 'memory', schemas: [{ name: 'broken.typeqlite', text: 'define entity person, owns missing;' }] })).rejects.toThrow(/^broken\.typeqlite: /);
    expect(session.state.open).toBe(false);
  });

  it('refuses a second Begin in the host’s own words', async () => {
    const session = new ExplorerSession(host);
    await session.open({ kind: 'memory', schemas: SCHEMA });
    await session.begin();
    expect(await session.begin()).toEqual({ ok: false, message: 'A transaction is already open on this session.' });
    await session.close();
  });

  it('finds the statement under the cursor from the host’s own statement.locate', async () => {
    const source = 'define attribute a value string;\n\nmatch $p isa person;\nselect $p;\n\ninsert $p isa person;';
    const { statements: located } = await host.call<{ statements: LocatedStatement[] }>('statement.locate', { source });
    expect(located.map((s) => s.text.split(' ')[0])).toEqual(['define', 'match', 'insert']);
    expect(statementAt(located, { line: 3, character: 2 })?.text).toContain('select $p');
    expect(statementAt(located, { line: 0, character: 0 })?.text).toContain('define');
    expect(statementAt(located, { line: 5, character: 0 })?.text).toContain('insert');
  });
});
