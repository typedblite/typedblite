import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { createInterface } from 'node:readline';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { browseStatement, ExplorerSession, statementAt, type HostCaller, type LocatedStatement } from '../src/index.js';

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

describe('exploring over the real host', () => {
  const COMPANY = [
    {
      name: 'company.typeqlite',
      text: `define attribute name value string; attribute since value integer;
        entity person, owns name, plays employment:employee; entity company, owns name, plays employment:employer;
        relation employment, relates employee, relates employer, owns since;`,
    },
  ];
  const WRITE = 'insert $p isa person, has name "Ada"; $q isa person, has name "Bob"; $c isa company, has name "Acme"; $e isa employment, links (employee: $p, employer: $c), has since 2020;';
  const opened = async (options = {}) => {
    const session = new ExplorerSession(host, options);
    await session.open({ kind: 'memory', schemas: COMPANY });
    await session.run(WRITE);
    return session;
  };
  const labels = (model: { graph?: { nodes: readonly { label: string }[] } }): string[] => (model.graph?.nodes ?? []).map((n) => n.label).sort();

  it('loads a node’s attributes, its relations, and a relation’s players, each as a statement in the Log', async () => {
    const session = await opened();
    let model = await session.run('match $x isa person, has name "Ada"; select $x;');
    const ada = model.graph!.nodes[0]!;
    model = await session.expand(model, { id: ada.id, what: 'attributes', scope: 'node' });
    expect(labels(model)).toEqual(['Ada', 'person']);
    expect(model.graph!.edges.map((e) => e.kind)).toEqual(['has']);
    expect(model.log.some((line) => line === `match $x iid ${ada.iid}; $x has $a; select $x, $a; limit 101;`)).toBe(true);
    expect(model.log.at(-1)).toBe('1 new node(s), 1 new edge(s)');

    model = await session.expand(model, { id: ada.id, what: 'relations', scope: 'node' });
    const job = model.graph!.nodes.find((n) => n.kind === 'relation')!;
    expect(model.graph!.edges.find((e) => e.kind === 'links')).toMatchObject({ source: job.id, target: ada.id, label: 'employee' });

    model = await session.expand(model, { id: job.id, what: 'links', scope: 'node' });
    expect(model.graph!.edges.filter((e) => e.kind === 'links').map((e) => e.label).sort()).toEqual(['employee', 'employer']);
    expect(labels(model)).toEqual(['Ada', 'company', 'employment', 'person']);
    await session.close();
  });

  it('loads for every node of a type, and a node already drawn is not drawn twice', async () => {
    const session = await opened();
    let model = await session.run('match $x isa person, has name "Ada"; select $x;');
    model = await session.expand(model, { id: model.graph!.nodes[0]!.id, what: 'attributes', scope: 'type' });
    expect(labels(model)).toEqual(['Ada', 'Bob', 'person', 'person']);
    expect(model.graph!.nodes.filter((n) => n.kind === 'entity')).toHaveLength(2);
    expect(model.log.some((line) => line.startsWith('match $x isa person; $x has $a;'))).toBe(true);
    await session.close();
  });

  it('stops at the limit and says more exist, and draws no more than the node limit', async () => {
    const session = await opened({ rowLimit: 1 });
    let model = await session.run('match $x isa person; select $x; limit 1;');
    model = await session.expand(model, { id: model.graph!.nodes[0]!.id, what: 'attributes', scope: 'type' });
    expect(model.graph!.nodes.filter((n) => n.kind === 'attribute')).toHaveLength(1);
    expect(model.log.at(-1)).toMatch(/stopped at 1 row\(s\), more exist/);
    await session.close();

    const bounded = await opened({ nodeLimit: 2 });
    let wide = await bounded.run('match $x isa person; select $x;');
    wide = await bounded.expand(wide, { id: wide.graph!.nodes[0]!.id, what: 'attributes', scope: 'type' });
    expect(wide.graph!.nodes).toHaveLength(2);
    expect(wide.graph!.hiddenNodes).toBeGreaterThan(0);
    expect(wide.log.at(-1)).toMatch(/node\(s\) not drawn: the Graph shows 2/);
    await bounded.close();
  });

  it('is a read: it writes nothing and opens no transaction, in either mode', async () => {
    const session = await opened();
    await session.begin();
    let model = await session.run('match $x isa person, has name "Ada"; select $x;');
    model = await session.expand(model, { id: model.graph!.nodes[0]!.id, what: 'relations', scope: 'type' });
    expect(session.state).toMatchObject({ mode: 'manual', uncommitted: false });
    await session.rollback();
    expect((await names(session)).sort()).toEqual(['Acme', 'Ada', 'Bob'].filter((n) => n !== 'Acme'));
    await session.close();
  });

  it('shows the detail of a thing and of a relation', async () => {
    const session = await opened();
    const model = await session.run('match $x isa employment; select $x;');
    const job = model.graph!.nodes[0]!;
    const { detail, log } = await session.detail(model, job.id);
    expect(detail).toMatchObject({ kind: 'relation', type: 'employment', attributes: [{ type: 'since', value: '2020' }], playsIn: [] });
    expect(detail!.players.map((p) => `${p.role}:${p.type}`).sort()).toEqual(['employee:person', 'employer:company']);
    expect(log.filter((line) => line.includes(' iid 0x')).length).toBe(3);
    await session.close();
  });

  it('browses the instances of a type, and of an attribute type', async () => {
    const session = await opened();
    expect(labels(await session.run(browseStatement('person', 100)!))).toEqual(['person', 'person']);
    expect(labels(await session.run(browseStatement('name', 100)!))).toEqual(['Acme', 'Ada', 'Bob']);
    await session.close();
  });
});
