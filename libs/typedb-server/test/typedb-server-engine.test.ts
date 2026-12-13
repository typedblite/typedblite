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

/** What a stub transaction was asked, in order: `open:write`, `query:<text>`, `commit`, `close`. */
interface StubTransaction {
  readonly id: string;
  readonly database: string;
  readonly timeout: number | undefined;
  readonly steps: string[];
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
  readonly transactions: StubTransaction[] = [];
  /** Scripted answers to queries in a transaction, in order; an empty answer when none is left. */
  transactionAnswers: Array<TypeDbResult<TypeDbAnswer>> = [];
  commitAnswer: TypeDbResult<null> = { ok: null };
  openAnswer: TypeDbResult<string> | undefined;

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

  async openTransaction(database: string, kind: TypeDbTransactionKind, options: { transactionTimeoutMillis?: number }) {
    if (this.openAnswer) return this.openAnswer;
    const id = `tx-${this.transactions.length + 1}`;
    this.transactions.push({ id, database, timeout: options.transactionTimeoutMillis, steps: [`open:${kind}`] });
    return { ok: id };
  }

  async query(transactionId: string, query: string, options: { answerCountLimit: number }) {
    this.transaction(transactionId).steps.push(`query:${query}`);
    expect(options.answerCountLimit).toBe(ANSWER_COUNT_LIMIT);
    return this.transactionAnswers.shift() ?? { ok: { answerType: 'ok' as const, answers: null, warning: null } };
  }

  async commit(transactionId: string) {
    this.transaction(transactionId).steps.push('commit');
    return this.commitAnswer;
  }

  async close(transactionId: string): Promise<TypeDbResult<null>> {
    this.transaction(transactionId).steps.push('close');
    return { failure: { status: 404, code: 'TSV12', message: '[TSV12] Operation failed: no open transaction.' } };
  }

  private transaction(id: string): StubTransaction {
    const found = this.transactions.find((transaction) => transaction.id === id);
    if (!found) throw new Error(`no stub transaction ${id}`);
    return found;
  }
}

const TSV12: TypeDbResult<never> = {
  failure: { status: 404, code: 'TSV12', message: '[TSV12] Operation failed: no open transaction.' },
};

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

  it('runs the handle’s transaction on one TypeDB write transaction', async () => {
    const client = new StubClient();
    const db = await TypeDBLiteDatabase.open({ name: 'app', engine: await connectWith(client, OPTIONS) });
    const result = await db.transaction(async (tx) => {
      await tx.execute('insert $p isa person;');
      await tx.query('match $p isa person; select $p;');
      return 'done';
    });
    expect(result).toBe('done');
    expect(client.transactions.map((t) => t.steps)).toEqual([
      ['open:write', 'query:insert $p isa person;', 'query:match $p isa person; select $p;', 'commit'],
    ]);
    expect(client.calls).toEqual([]);
    expect(new TransactionsNotSupportedError('x')).toBeInstanceOf(Error);
    await db.close();
  });
});

describe('transactions', () => {
  it('commits when the work resolves, passing the timeout it was given', async () => {
    const client = new StubClient();
    const engine = await connectWith(client, { ...OPTIONS, transactionTimeoutMs: 1500 });
    const answer = await engine.transaction(async () => {
      await engine.execute('insert $p isa person;');
      return 7;
    });
    expect(answer).toBe(7);
    expect(client.transactions).toEqual([
      { id: 'tx-1', database: 'app', timeout: 1500, steps: ['open:write', 'query:insert $p isa person;', 'commit'] },
    ]);
  });

  it('answers a read in the transaction with rows, and a write with the wrote fact', async () => {
    const client = new StubClient();
    client.transactionAnswers.push(
      { ok: { answerType: 'conceptRows', queryType: 'write', answers: [{ data: {} }], warning: null } },
      rows({ n: { kind: 'value', value: 'Ada', valueType: 'string' } }),
    );
    const engine = await connectWith(client, OPTIONS);
    await engine.transaction(async () => {
      expect((await engine.execute('insert $p isa person;')).diagnostics[0]).toMatchObject({ code: DiagnosticCode.wrote });
      const read = await engine.query('match let $n = "Ada"; select $n;');
      expect(read.rows[0]?.['n']?.asString()).toBe('Ada');
      expect(read.diagnostics[0]).toMatchObject({ code: DiagnosticCode.projected });
    });
  });

  it('🔴 closes the transaction unsaved when the work throws, and rethrows the same error', async () => {
    const client = new StubClient();
    const engine = await connectWith(client, OPTIONS);
    const boom = new Error('boom');
    await expect(
      engine.transaction(async () => {
        await engine.execute('insert $p isa person;');
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(client.transactions[0]?.steps).toEqual(['open:write', 'query:insert $p isa person;', 'close']);
  });

  it('🔴 throws TypeDB’s refusal at commit, and keeps nothing (D11)', async () => {
    const client = new StubClient();
    client.commitAnswer = {
      failure: { status: 400, code: 'CNT5', message: "[CNT5] Constraint '@card(1..1)' has been violated: found 0 instances." },
    };
    const engine = await connectWith(client, OPTIONS);
    const error = await caught(() => engine.transaction(async () => engine.execute('insert $p isa person;')));
    expect(error.message).toContain('@card(1..1)');
    expect(diagnosticOf(error)?.code).toBe('typedb.CNT5');
    expect(client.transactions[0]?.steps).toEqual(['open:write', 'query:insert $p isa person;', 'commit', 'close']);
  });

  it('🔴 refuses every later statement once one was refused, since TypeDB closed the transaction', async () => {
    const client = new StubClient();
    client.transactionAnswers.push({
      failure: { status: 400, code: 'CNT9', message: "[CNT9] Constraint '@unique' has been violated." },
    });
    const engine = await connectWith(client, OPTIONS);
    const error = await caught(() =>
      engine.transaction(async () => {
        await engine.execute('insert $p isa person, has id "a";').catch(() => undefined);
        await engine.execute('insert $p isa person, has id "b";');
      }),
    );
    expect(diagnosticOf(error)?.code).toBe(TypeDBServerDiagnosticCode.transactionFailed);
    expect(error.message).toContain("Constraint '@unique' has been violated");
    expect(diagnosticOf((error as Error & { cause?: unknown }).cause)?.code).toBe('typedb.CNT9');
    // The second statement never reached the server, and nothing was committed.
    expect(client.transactions[0]?.steps).toEqual(['open:write', 'query:insert $p isa person, has id "a";', 'close']);
  });

  it('🔴 never reports committed a work that caught a refusal and resolved', async () => {
    const client = new StubClient();
    client.transactionAnswers.push({ failure: { status: 400, code: 'CNT9', message: '[CNT9] duplicate' } });
    const engine = await connectWith(client, OPTIONS);
    const error = await caught(() =>
      engine.transaction(async () => {
        await engine.execute('insert $p isa person;').catch(() => undefined);
        return 'resolved anyway';
      }),
    );
    expect(diagnosticOf(error)?.code).toBe(TypeDBServerDiagnosticCode.transactionFailed);
    expect(client.transactions[0]?.steps).not.toContain('commit');
  });

  it('reports a transaction past its timeout as expired, not as a refusal', async () => {
    const client = new StubClient();
    client.transactionAnswers.push(TSV12);
    const engine = await connectWith(client, { ...OPTIONS, transactionTimeoutMs: 1500 });
    const error = await caught(() => engine.transaction(async () => engine.execute('insert $p isa person;')));
    expect(diagnosticOf(error)?.code).toBe(TypeDBServerDiagnosticCode.transactionExpired);
    expect(error.message).toContain('1500 ms');
  });

  it('reports an expiry found at commit, naming TypeDB’s default timeout when none was given', async () => {
    const client = new StubClient();
    client.commitAnswer = TSV12;
    const engine = await connectWith(client, OPTIONS);
    const error = await caught(() => engine.transaction(async () => undefined));
    expect(diagnosticOf(error)?.code).toBe(TypeDBServerDiagnosticCode.transactionExpired);
    expect(error.message).toContain("TypeDB's default timeout");
  });

  it('throws when the transaction cannot be opened, and runs none of the work', async () => {
    const client = new StubClient();
    client.openAnswer = { failure: { status: 0, code: 'unreachable', message: 'Could not reach the TypeDB server' } };
    const engine = await connectWith(client, OPTIONS);
    let ran = false;
    const error = await caught(() =>
      engine.transaction(async () => {
        ran = true;
      }),
    );
    expect(diagnosticOf(error)?.code).toBe('typedb.unreachable');
    expect(ran).toBe(false);
  });

  it('refuses a cut answer inside a transaction too (D10)', async () => {
    const client = new StubClient();
    client.transactionAnswers.push({
      ok: { answerType: 'conceptRows', answers: [], warning: 'Read query results limit (10000) exceeded.' },
    });
    const engine = await connectWith(client, OPTIONS);
    const error = await caught(() => engine.transaction(async () => engine.query('match $p isa person; select $p;')));
    expect(diagnosticOf(error)?.code).toBe(TypeDBServerDiagnosticCode.answerTruncated);
  });

  it('refuses a transaction or a define from inside a transaction, instead of waiting on itself', async () => {
    const client = new StubClient();
    const engine = await connectWith(client, OPTIONS);
    await engine.transaction(async () => {
      expect(diagnosticOf(await caught(() => engine.transaction(async () => undefined)))?.code).toBe(
        TypeDBServerDiagnosticCode.nestedTransaction,
      );
      expect(diagnosticOf(await caught(() => engine.define('define entity a;')))?.code).toBe(
        TypeDBServerDiagnosticCode.defineInTransaction,
      );
    });
    expect(client.transactions).toHaveLength(1);
  });

  it('🔴 runs a call from outside the work as a one-shot query, never inside the open transaction', async () => {
    const client = new StubClient();
    const engine = await connectWith(client, OPTIONS);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const transaction = engine.transaction(async () => {
      await engine.execute('insert $p isa person, has id "inside";');
      await held;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await engine.query('match $p isa person; select $p;');
    // A write from outside waits for the transaction to end (one write at a time), then runs on its own.
    const outside = engine.execute('insert $p isa person, has id "outside";');
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(client.calls.map((call) => call.kind)).toEqual(['read']);
    release();
    await transaction;
    await outside;
    expect(client.calls.map((call) => call.query)).toEqual([
      'match $p isa person; select $p;',
      'insert $p isa person, has id "outside";',
    ]);
    expect(client.transactions[0]?.steps).toEqual(['open:write', 'query:insert $p isa person, has id "inside";', 'commit']);
  });

  it('runs a call made after the transaction ended as a one-shot, even from the work’s own context', async () => {
    const client = new StubClient();
    const engine = await connectWith(client, OPTIONS);
    let later!: () => Promise<unknown>;
    await engine.transaction(async () => {
      later = () => engine.execute('insert $p isa person;');
    });
    await later();
    expect(client.calls).toHaveLength(1);
    expect(client.transactions[0]?.steps).toEqual(['open:write', 'commit']);
  });

  it('closes an open transaction unsaved when the engine closes, and commits nothing after', async () => {
    const client = new StubClient();
    const engine = await connectWith(client, OPTIONS);
    const error = await caught(() =>
      engine.transaction(async () => {
        await engine.execute('insert $p isa person;');
        await engine.close();
      }),
    );
    expect(diagnosticOf(error)?.code).toBe(TypeDBServerDiagnosticCode.closed);
    expect(client.transactions[0]?.steps).toEqual(['open:write', 'query:insert $p isa person;', 'close']);
  });

  it('refuses a transaction on a closed engine', async () => {
    const client = new StubClient();
    const engine = await connectWith(client, OPTIONS);
    await engine.close();
    expect(diagnosticOf(await caught(() => engine.transaction(async () => undefined)))?.code).toBe(
      TypeDBServerDiagnosticCode.closed,
    );
    expect(client.transactions).toEqual([]);
  });
});

/**
 * One write at a time per engine (ADR-019, Amendment: Phase 03): TypeDB lets two concurrent writers both commit the same
 * `@key`, so the engine runs its writes in turn, as TypeDBLite does, and the second writer sees the first's key.
 */
describe('one write at a time', () => {
  /** A client whose one-shot writes and transaction opens wait until released, recording when each starts and ends. */
  class GatedClient extends StubClient {
    readonly events: string[] = [];
    private readonly gates: Array<() => void> = [];

    release(): void {
      this.gates.shift()?.();
    }

    async waiting(count: number): Promise<void> {
      while (this.gates.length < count) await new Promise((resolve) => setTimeout(resolve, 1));
    }

    override async oneShot(database: string, kind: TypeDbTransactionKind, query: string, options: { answerCountLimit: number }) {
      this.events.push(`start:${query}`);
      if (kind !== 'read') await new Promise<void>((resolve) => this.gates.push(resolve));
      const answer = await super.oneShot(database, kind, query, options);
      this.events.push(`end:${query}`);
      return answer;
    }

    override async openTransaction(database: string, kind: TypeDbTransactionKind, options: { transactionTimeoutMillis?: number }) {
      this.events.push('start:transaction');
      return super.openTransaction(database, kind, options);
    }

    override async commit(transactionId: string) {
      const answer = await super.commit(transactionId);
      this.events.push('end:transaction');
      return answer;
    }
  }

  it('🔴 runs two writes asked for at once one after the other, in the order asked', async () => {
    const client = new GatedClient();
    const engine = await connectWith(client, OPTIONS);
    const first = engine.execute('insert $p isa person, has id "a";');
    const second = engine.execute('insert $p isa person, has id "a";');
    await client.waiting(1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(client.events).toEqual(['start:insert $p isa person, has id "a";']);
    client.release();
    await first;
    await client.waiting(1);
    client.release();
    await second;
    expect(client.events).toEqual([
      'start:insert $p isa person, has id "a";',
      'end:insert $p isa person, has id "a";',
      'start:insert $p isa person, has id "a";',
      'end:insert $p isa person, has id "a";',
    ]);
  });

  it('opens a transaction only after the write before it ends, and runs the next write after it commits', async () => {
    const client = new GatedClient();
    const engine = await connectWith(client, OPTIONS);
    const before = engine.execute('insert $p isa person, has id "before";');
    const transaction = engine.transaction(async () => {
      // Inside the work: runs in the transaction straight away, never waiting on the transaction itself.
      await engine.execute('insert $p isa person, has id "inside";');
    });
    const after = engine.define('define attribute nickname, value string;');
    await client.waiting(1);
    expect(client.events).toEqual(['start:insert $p isa person, has id "before";']);
    client.release();
    await before;
    await transaction;
    await client.waiting(1);
    client.release();
    await after;
    expect(client.events).toEqual([
      'start:insert $p isa person, has id "before";',
      'end:insert $p isa person, has id "before";',
      'start:transaction',
      'end:transaction',
      'start:define attribute nickname, value string;',
      'end:define attribute nickname, value string;',
    ]);
    expect(client.transactions[0]?.steps).toEqual(['open:write', 'query:insert $p isa person, has id "inside";', 'commit']);
  });

  it('lets reads run while a write waits', async () => {
    const client = new GatedClient();
    const engine = await connectWith(client, OPTIONS);
    const write = engine.execute('insert $p isa person;');
    await client.waiting(1);
    await engine.query('match $p isa person; select $p;');
    expect(client.events).toEqual([
      'start:insert $p isa person;',
      'start:match $p isa person; select $p;',
      'end:match $p isa person; select $p;',
    ]);
    client.release();
    await write;
  });

  it('runs the next write after one that failed, and still reports the failure', async () => {
    const client = new StubClient();
    const engine = await connectWith(client, OPTIONS);
    client.answers.push({ failure: { status: 400, code: 'CNT9', message: '[CNT9] duplicate key' } });
    const failed = caught(() => engine.execute('insert $p isa person, has id "a";'));
    const next = engine.execute('insert $p isa person, has id "b";');
    expect(diagnosticOf(await failed)?.code).toBe('typedb.CNT9');
    await next;
    expect(client.calls.map((call) => call.query)).toEqual([
      'insert $p isa person, has id "a";',
      'insert $p isa person, has id "b";',
    ]);
  });

  it('runs the next write after a transaction whose work threw', async () => {
    const client = new StubClient();
    const engine = await connectWith(client, OPTIONS);
    const thrown = new Error('the work failed');
    const failed = caught(() =>
      engine.transaction(async () => {
        throw thrown;
      }),
    );
    const next = engine.execute('insert $p isa person;');
    expect(await failed).toBe(thrown);
    await next;
    expect(client.calls).toHaveLength(1);
  });

  it('refuses a write still waiting when the engine closes', async () => {
    const client = new GatedClient();
    const engine = await connectWith(client, OPTIONS);
    const first = engine.execute('insert $p isa person, has id "a";');
    const waiting = caught(() => engine.execute('insert $p isa person, has id "b";'));
    await client.waiting(1);
    await engine.close();
    client.release();
    await first;
    expect(diagnosticOf(await waiting)?.code).toBe(TypeDBServerDiagnosticCode.closed);
    expect(client.events).toEqual(['start:insert $p isa person, has id "a";', 'end:insert $p isa person, has id "a";']);
  });
});
