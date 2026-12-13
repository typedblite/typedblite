import { describe, expect, it } from 'vitest';

import {
  TransactionsNotSupportedError,
  TypeDBLiteDatabase,
  isUniqueConstraintViolation,
  requiredRowString,
  rowNumber,
} from '@typedblite/node-host';
import { DiagnosticCode, diagnosticOf } from '@typedblite/runtime';

import type { TypeDbAnswer, TypeDbClient, TypeDbResult, TypeDbTransactionKind } from '../src/typedb-client.js';
import { ANSWER_COUNT_LIMIT, TypeDBServerDiagnosticCode, connectWith } from '../src/typedb-server-engine.js';

interface Call {
  readonly database: string;
  readonly kind: TypeDbTransactionKind;
  readonly query: string;
  readonly answerCountLimit: number;
}

/** A client that answers from a script, and records what it was asked. Never a network. */
class StubClient implements TypeDbClient {
  readonly calls: Call[] = [];
  readonly created: string[] = [];
  databases = new Set(['app']);
  versionAnswer: TypeDbResult<{ distribution: string; version: string }> = {
    ok: { distribution: 'TypeDB CE', version: '3.10.4' },
  };
  answers: Array<TypeDbResult<TypeDbAnswer>> = [];

  async version() {
    return this.versionAnswer;
  }

  async databaseExists(name: string): Promise<TypeDbResult<boolean>> {
    return { ok: this.databases.has(name) };
  }

  async createDatabase(name: string): Promise<TypeDbResult<null>> {
    this.created.push(name);
    this.databases.add(name);
    return { ok: null };
  }

  async oneShot(database: string, kind: TypeDbTransactionKind, query: string, options: { answerCountLimit: number }) {
    this.calls.push({ database, kind, query, answerCountLimit: options.answerCountLimit });
    return this.answers.shift() ?? { ok: { answerType: 'ok' as const, answers: null, warning: null } };
  }
}

const OPTIONS = { address: 'http://typedb:8000', database: 'app', username: 'admin', password: 'secret-password' };

const rows = (...data: Array<Record<string, unknown>>): TypeDbResult<TypeDbAnswer> => ({
  ok: { answerType: 'conceptRows', queryType: 'read', answers: data.map((d) => ({ data: d, involvedBlocks: [0] })), warning: null },
});

const caught = async (work: () => Promise<unknown>): Promise<Error> => {
  try {
    await work();
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a throw');
};

describe('connecting', () => {
  it('uses an existing database and creates nothing', async () => {
    const client = new StubClient();
    const engine = await connectWith(client, OPTIONS);
    expect(engine.database).toBe('app');
    expect(client.created).toEqual([]);
  });

  it("refuses a missing database by default, naming it and 'if-missing', without the password", async () => {
    const client = new StubClient();
    const error = await caught(() => connectWith(client, { ...OPTIONS, database: 'apq' }));
    expect(error.message).toContain("no database 'apq'");
    expect(error.message).toContain("createDatabase: 'if-missing'");
    expect(error.message).not.toContain('secret-password');
    expect(diagnosticOf(error)?.code).toBe(TypeDBServerDiagnosticCode.databaseMissing);
    expect(client.created).toEqual([]);
  });

  it("creates a missing database only on 'if-missing'", async () => {
    const client = new StubClient();
    await connectWith(client, { ...OPTIONS, database: 'fresh', createDatabase: 'if-missing' });
    expect(client.created).toEqual(['fresh']);
    await expect(connectWith(new StubClient(), { ...OPTIONS, database: 'fresh', createDatabase: 'never' })).rejects.toThrow(
      "no database 'fresh'",
    );
  });

  it('throws the sign-in refusal with its code', async () => {
    const client = new StubClient();
    client.versionAnswer = { failure: { status: 401, code: 'AUT1', message: '[AUT1] Invalid credential supplied.' } };
    const error = await caught(() => connectWith(client, OPTIONS));
    expect(error.message).toBe('[AUT1] Invalid credential supplied.');
    expect(diagnosticOf(error)).toMatchObject({ code: 'typedb.AUT1', severity: 1, source: 'typedb' });
  });

  it('marks a server that could not be reached', async () => {
    const client = new StubClient();
    client.versionAnswer = { failure: { status: 0, code: 'unreachable', message: 'Could not reach the TypeDB server' } };
    expect(diagnosticOf(await caught(() => connectWith(client, OPTIONS)))?.code).toBe('typedb.unreachable');
  });

  it('marks a refusal that came with no TypeDB code by its HTTP status', async () => {
    const client = new StubClient();
    client.versionAnswer = { failure: { status: 503, code: undefined, message: 'answered HTTP 503' } };
    expect(diagnosticOf(await caught(() => connectWith(client, OPTIONS)))?.code).toBe('typedb.503');
  });
});

describe('the five methods, outside a transaction', () => {
  it('runs define, execute and query each as one query in its own transaction, with the answer limit lifted', async () => {
    const client = new StubClient();
    const engine = await connectWith(client, OPTIONS);
    await engine.define('define entity person;');
    await engine.execute('insert $p isa person;');
    await engine.query('match $p isa person; select $p;');
    expect(client.calls.map((call) => [call.kind, call.database])).toEqual([
      ['schema', 'app'],
      ['write', 'app'],
      ['read', 'app'],
    ]);
    expect(client.calls.every((call) => call.answerCountLimit === ANSWER_COUNT_LIMIT)).toBe(true);
    expect(ANSWER_COUNT_LIMIT).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('answers rows of cells, with the projected fact marked as TypeDB’s', async () => {
    const client = new StubClient();
    client.answers.push(
      rows({
        p: { iid: '0x1e00000000000000000000', kind: 'entity', type: { kind: 'entityType', label: 'person' } },
        n: { kind: 'attribute', type: { kind: 'attributeType', label: 'name', valueType: 'string' }, value: 'Ada', valueType: 'string' },
        absent: null,
      }),
    );
    const engine = await connectWith(client, OPTIONS);
    const answer = await engine.query('match $p isa person, has name $n; select $p, $n;');
    expect(answer.rows).toHaveLength(1);
    expect(Object.keys(answer.rows[0] ?? {})).toEqual(['p', 'n']);
    expect(answer.rows[0]?.['p']?.iidHex).toBe('0x1e00000000000000000000');
    expect(answer.rows[0]?.['n']?.asString()).toBe('Ada');
    expect(answer.diagnostics).toEqual([
      expect.objectContaining({ code: DiagnosticCode.projected, severity: 3, source: 'typedb' }),
    ]);
  });

  it('marks a write with the wrote fact', async () => {
    const client = new StubClient();
    client.answers.push({ ok: { answerType: 'conceptRows', queryType: 'write', answers: [{ data: {} }], warning: null } });
    const engine = await connectWith(client, OPTIONS);
    const answer = await engine.execute('match $p isa person; delete $p;');
    expect(answer.rows).toEqual([{}]);
    expect(answer.diagnostics[0]).toMatchObject({ code: DiagnosticCode.wrote, source: 'typedb' });
  });

  it('passes a fetch’s documents through as TypeDB gave them', async () => {
    const client = new StubClient();
    const documents = [{ dec: ['12.3dec'], s: 'text' }];
    client.answers.push({ ok: { answerType: 'conceptDocuments', answers: documents, warning: null } });
    const engine = await connectWith(client, OPTIONS);
    const answer = await engine.query('match $h isa holder; fetch { "s": $h.s };');
    expect(answer.rows).toEqual([]);
    expect(answer.documents).toEqual(documents);
  });

  it('answers define with no facts but a warning, if TypeDB gave one', async () => {
    const client = new StubClient();
    client.answers.push({ ok: { answerType: 'ok', answers: null, warning: 'something to know' } });
    const engine = await connectWith(client, OPTIONS);
    expect((await engine.define('define entity person;')).diagnostics).toEqual([
      expect.objectContaining({ code: TypeDBServerDiagnosticCode.warning, message: 'something to know', severity: 2 }),
    ]);
  });

  it('refuses an answer TypeDB cut short instead of returning the rows it has (D10)', async () => {
    const client = new StubClient();
    client.answers.push({
      ok: {
        answerType: 'conceptRows',
        answers: [],
        warning: 'Read query results limit (10000) exceeded. Not all answers are returned.',
      },
    });
    const engine = await connectWith(client, OPTIONS);
    const error = await caught(() => engine.query('match $p isa person; select $p;'));
    expect(error.message).toContain('Read query results limit (10000) exceeded');
    expect(diagnosticOf(error)?.code).toBe(TypeDBServerDiagnosticCode.answerTruncated);
  });

  it('refuses an integer it cannot hold exactly', async () => {
    const client = new StubClient();
    client.answers.push(rows({ j: { kind: 'value', value: 9007199254740994, valueType: 'integer' } }));
    const engine = await connectWith(client, OPTIONS);
    const error = await caught(() => engine.query('match $h isa holder, has i $i; let $j = $i + 1; select $j;'));
    expect(diagnosticOf(error)?.code).toBe(TypeDBServerDiagnosticCode.integerOutOfRange);
  });

  it('throws a parse error as the runtime’s parseFailed, keeping TypeDB’s message', async () => {
    const client = new StubClient();
    client.answers.push({ failure: { status: 400, code: 'TQL0', message: '[TQL0] Parsing error.' } });
    const engine = await connectWith(client, OPTIONS);
    const error = await caught(() => engine.query('match $p isa;'));
    expect(error.message).toBe('[TQL0] Parsing error.');
    expect(diagnosticOf(error)).toMatchObject({ code: DiagnosticCode.parseFailed, source: 'typedb' });
  });

  it('throws a duplicate key as typedb.CNT9, which the unique-constraint detector reads (D11)', async () => {
    const client = new StubClient();
    const message =
      "[CNT9] Constraint '@unique' has been violated: there is a conflict for value '\"g1\"'.\n" +
      "[DVL9] Instance [1E00 0000 0000 0000 0000 01] of type 'graph' has a key constraint violation for attribute " +
      "ownership of 'graph-id', since it is not the unique owner of attribute '\"g1\"'.";
    client.answers.push({ failure: { status: 400, code: 'CNT9', message } });
    const engine = await connectWith(client, OPTIONS);
    const error = await caught(() => engine.execute('insert $g isa graph, has graph-id "g1";'));
    expect(diagnosticOf(error)?.code).toBe('typedb.CNT9');
    expect(isUniqueConstraintViolation(error, 'graph-id')).toBe(true);
  });

  it('does nothing on persist, and refuses every call once closed', async () => {
    const client = new StubClient();
    const engine = await connectWith(client, OPTIONS);
    await engine.persist();
    await engine.close();
    for (const call of [() => engine.query('match $p isa person;'), () => engine.persist(), () => engine.define('define entity a;')]) {
      expect(diagnosticOf(await caught(call))?.code).toBe(TypeDBServerDiagnosticCode.closed);
    }
    // 🔴 The client has no delete: closing can never remove the shared database.
    expect('deleteDatabase' in client).toBe(false);
    expect(client.databases.has('app')).toBe(true);
  });
});

describe('behind TypeDBLiteDatabase', () => {
  it('serves the row readers the stores use', async () => {
    const client = new StubClient();
    client.answers.push(
      rows({
        id: { kind: 'attribute', type: { kind: 'attributeType', label: 'graph-id', valueType: 'string' }, value: 'g1', valueType: 'string' },
        size: { kind: 'attribute', type: { kind: 'attributeType', label: 'size', valueType: 'double' }, value: 2, valueType: 'double' },
      }),
    );
    const db = await TypeDBLiteDatabase.open({ name: 'app', engine: await connectWith(client, OPTIONS) });
    const result = await db.query('match $g isa graph, has graph-id $id, has size $size; select $id, $size;');
    expect(requiredRowString(result.rows[0] ?? {}, 'id')).toBe('g1');
    expect(rowNumber(result.rows[0] ?? {}, 'size')).toBe(2);
    await db.close();
  });

  it('is refused a transaction until Phase 02 gives it one, and runs none of the work', async () => {
    const client = new StubClient();
    const db = await TypeDBLiteDatabase.open({ name: 'app', engine: await connectWith(client, OPTIONS) });
    let ran = false;
    await expect(
      db.transaction(async () => {
        ran = true;
      }),
    ).rejects.toBeInstanceOf(TransactionsNotSupportedError);
    expect(ran).toBe(false);
    await db.close();
  });
});
