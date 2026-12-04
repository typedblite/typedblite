import { afterEach, describe, expect, it } from 'vitest';

import { Session, type RunResult } from '../src/index.js';

/**
 * `run(source, { structured: true })` answers each cell with its kind, type and iid (ADR-017 D4). Without the option the answer is
 * what it always was: `cells` is absent, not empty, so a consumer that never asked cannot tell this exists.
 */
const SCHEMA = `define
  attribute name value string;
  attribute since value integer;
  entity person, owns name, plays employment:employee;
  entity company, owns name, plays employment:employer;
  entity startup sub company;
  relation employment, relates employee, relates employer, owns since;`;

const open: Session[] = [];
afterEach(async () => {
  for (const session of open.splice(0)) await session.close();
});
async function store(): Promise<Session> {
  const session = new Session(':memory:');
  open.push(session);
  await session.run(SCHEMA);
  await session.run(
    'insert $p isa person, has name "Ada"; $c isa startup, has name "Acme"; $e isa employment, links (employee: $p, employer: $c), has since 2020;',
  );
  return session;
}
const rowsOf = (result: RunResult) => {
  if (result.kind === 'refused') throw new Error(result.message);
  return result;
};

describe('structured cells', () => {
  it('are absent unless asked for, and then the answer is the one it always was', async () => {
    const session = await store();
    const plain = rowsOf(await session.run('match $e isa employment; select $e;'));
    expect('cells' in plain).toBe(false);
    expect(rowsOf(await session.run('match $e isa employment; select $e;', {})).cells).toBeUndefined();
    expect(rowsOf(await session.run('match $e isa employment; select $e;', { structured: false })).cells).toBeUndefined();
  });

  it('keep `rows` exactly as they are, and answer one cell row for each', async () => {
    const session = await store();
    const query = 'match $p isa person, has name $n; select $p, $n;';
    const plain = rowsOf(await session.run(query));
    const structured = rowsOf(await session.run(query, { structured: true }));
    expect(structured.rows).toEqual(plain.rows);
    expect(structured.cells).toHaveLength(structured.rows.length);
    expect(structured.diagnostics).toEqual(plain.diagnostics);
  });

  it('carry an entity or a relation with its own type and the iid that pins it', async () => {
    const session = await store();
    // `startup` is a `company`; TypeDB answers the instance's own type, not the one the query wrote.
    const answer = rowsOf(await session.run('match $c isa company; $e isa employment; select $c, $e;', { structured: true }));
    const cell = answer.cells![0]!;
    expect(cell['c']).toEqual({ kind: 'entity', type: 'startup', iid: expect.stringMatching(/^0x[0-9a-f]+$/) });
    expect(cell['e']).toEqual({ kind: 'relation', type: 'employment', iid: expect.stringMatching(/^0x[0-9a-f]+$/) });
    // The iid is what `$x iid …` matches: asking for it back returns that thing.
    const iid = (cell['c'] as { iid: string }).iid;
    const pinned = rowsOf(await session.run(`match $x iid ${iid}; select $x;`, { structured: true }));
    expect(pinned.cells).toEqual([{ x: { kind: 'entity', type: 'startup', iid } }]);
  });

  it('carry an attribute with its type and value, which the string rendering loses', async () => {
    const session = await store();
    const answer = rowsOf(await session.run('match $p isa person, has name $n, has name $m; $e isa employment, has since $s; select $n, $s;', { structured: true }));
    expect(answer.rows[0]).toEqual({ n: 'Ada', s: '2020' });
    expect(answer.cells![0]).toEqual({ n: { kind: 'attribute', type: 'name', value: 'Ada' }, s: { kind: 'attribute', type: 'since', value: '2020' } });
  });

  it('carry a value, a type, and the role a player plays', async () => {
    const session = await store();
    const roles = rowsOf(await session.run('match $e isa employment, links ($r: $x); select $r, $x;', { structured: true }));
    expect(roles.cells!.map((row) => row['r'])).toEqual(
      expect.arrayContaining([
        { kind: 'type', label: 'employment:employee' },
        { kind: 'type', label: 'employment:employer' },
      ]),
    );
    const count = rowsOf(await session.run('match $p isa person; reduce $c = count;', { structured: true }));
    expect(count.cells).toEqual([{ c: { kind: 'value', valueType: 'integer', value: '1' } }]);
  });

  it('answer a write that returns rows, and nothing for a define', async () => {
    const session = await store();
    const written = rowsOf(await session.run('insert $p isa person, has name "Bob";', { structured: true }));
    expect(written.kind).toBe('ok');
    expect(written.cells).toHaveLength(written.rows.length);
    const defined = rowsOf(await session.run('define attribute nick value string;', { structured: true }));
    expect(defined.cells).toBeUndefined();
  });

  it('are never added to a refusal', async () => {
    const session = await store();
    const refused = await session.run('match $x isa nothing; select $x;', { structured: true });
    expect(refused.kind).toBe('refused');
    expect('cells' in refused).toBe(false);
  });
});
