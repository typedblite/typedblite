import 'reflect-metadata';
import { probeInput } from '@devx-micro/app-runtime';
import { CommandBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import type { RunResult } from '@typedblite/session';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createHostOperations, EngineHostModule, OpenSessionCommand, RunStatementCommand, type SessionInfo } from '../src/index.js';

/** `session.run` with `structured` answers each cell with its kind, type and iid (ADR-017 D4), and without it answers what it always did. */
const run = createHostOperations().find((operation) => operation.name === 'session.run')!;
const validate = (input: Record<string, unknown>) => run.validate!(probeInput(input).input);

describe('session.run input: structured', () => {
  it('is optional, and a boolean or the words a command-line flag gives', () => {
    expect(run.createRequest(validate({ session: 's1', statement: 'x' }))).toMatchObject({ structured: undefined });
    expect(run.createRequest(validate({ session: 's1', statement: 'x', structured: true }))).toMatchObject({ structured: true });
    expect(run.createRequest(validate({ session: 's1', statement: 'x', structured: 'true' }))).toMatchObject({ structured: true });
    expect(run.createRequest(validate({ session: 's1', statement: 'x', structured: 'false' }))).toMatchObject({ structured: false });
  });

  it('refuses anything else by name', () => {
    expect(() => validate({ session: 's1', statement: 'x', structured: 'yes' })).toThrow(/session\.run's 'structured' must be true or false/);
    expect(() => validate({ session: 's1', statement: 'x', structured: 1 })).toThrow(/must be true or false/);
  });

  it('is in the schema (that it agrees with `validate` is `operations.test.ts`)', () => {
    expect((run.inputSchema as { properties: Record<string, unknown> }).properties['structured']).toEqual({ type: 'boolean' });
  });
});

let app: TestingModule;
let commands: CommandBus;
beforeEach(async () => {
  app = await Test.createTestingModule({ imports: [EngineHostModule] }).compile();
  await app.init();
  commands = app.get(CommandBus);
});
afterEach(async () => {
  await app.close();
});

describe('through the host', () => {
  async function opened(): Promise<string> {
    const info = (await commands.execute(
      new OpenSessionCommand(':memory:', 'define attribute name value string; entity person, owns name;'),
    )) as SessionInfo;
    await commands.execute(new RunStatementCommand(info.id, 'insert $p isa person, has name "Ada";'));
    return info.id;
  }

  it('answers cells beside rows on a session, and only when asked', async () => {
    const id = await opened();
    const query = 'match $p isa person, has name $n; select $p, $n;';
    const plain = (await commands.execute(new RunStatementCommand(id, query))) as RunResult;
    const asked = (await commands.execute(new RunStatementCommand(id, query, undefined, true))) as RunResult;
    expect('cells' in plain).toBe(false);
    expect(asked).toMatchObject({ kind: 'rows', rows: (plain as unknown as { rows: unknown }).rows });
    expect((asked as unknown as { cells: unknown[] }).cells).toEqual([
      { p: { kind: 'entity', type: 'person', iid: expect.stringMatching(/^0x/) }, n: { kind: 'attribute', type: 'name', value: 'Ada' } },
    ]);
  });

  it('answers them on a one-shot run over a location too', async () => {
    const answer = (await commands.execute(new RunStatementCommand(undefined, 'define attribute a value string;', ':memory:', true))) as RunResult;
    expect(answer.kind).toBe('ok');
  });
});
