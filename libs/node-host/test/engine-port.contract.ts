import { afterAll, afterEach, describe, expect, it } from 'vitest';

import {
  isUniqueConstraintViolation,
  requiredRowString,
  rowString,
  TypeDBLiteDatabase,
  type EmbeddedDatabase,
} from '../src/typedblite-database.js';

/**
 * The engine contract: what any engine behind the port (`EmbeddedDatabase`) must do for `TypeDBLiteDatabase` and the
 * stores on it to behave the same. ADR-002 Decision 3's two guarantees are in it, and so is every transaction rule the
 * handle relies on (ADR-019, Phase 02 of the TypeDB server adapter).
 *
 * It runs on the local engine in every test run (`typedblite-database.contract.test.ts`) and on a TypeDB server in
 * `typedblite-typedb-server:test-server`. Not public API: a test-support module, reached by path.
 *
 * @privateRemarks
 * 🔴 **Where engines may differ, the subject says how, and the suite holds it to that.** A difference is recorded
 * here, with the engine's own answer, rather than skipped: a store that moves to a server meets it, so it must be
 * known, and a change in it must fail a test.
 */

/** What an engine answers where engines are allowed to differ. */
export interface EngineDifferences {
  /**
   * A write that leaves an instance without its `@key`: TypeDB refuses it when the transaction commits; TypeDBLite
   * accepts it.
   */
  readonly missingKey: 'refused' | 'accepted';
  /**
   * After a refused statement inside a transaction, whether the work can go on in it. TypeDB closes the transaction at
   * the refusal, so the next statement is refused and nothing commits even when the work caught the refusal;
   * TypeDBLite's transaction stays open, and what the work wrote before and after the refusal commits.
   */
  readonly afterRefusalInTransaction: 'continues' | 'ends';
  /**
   * Two engines on one database, each in a write transaction inserting the same `@key` value. `'serialized'`: the
   * second transaction cannot start until the first ends, so the case does not arise. `'both-commit'`: TypeDB's
   * snapshot isolation lets both commit, and the database holds two owners of the key (ADR-019, Consequences).
   */
  readonly concurrentDuplicateKey: 'serialized' | 'refused' | 'both-commit';
}

/** The engine under test. */
export interface EnginePortSubject {
  /** A database name no test has used. */
  name(): string;
  /** An engine on the named database, which is created if it does not exist. A second open finds what was written. */
  open(name: string): Promise<EmbeddedDatabase>;
  /** Called once after the suite, to remove what it made. */
  cleanup?(): Promise<void>;
  readonly differences: EngineDifferences;
}

const SCHEMA = `define

entity widget,
    owns widget-id @key,
    owns widget-label,
    plays pairing:left,
    plays pairing:right;

relation pairing,
    relates left,
    relates right;

attribute widget-id, value string;
attribute widget-label, value string;
`;

const insert = (id: string) => `insert $w isa widget, has widget-id "${id}";`;

const ids = async (db: { query(query: string): Promise<{ rows: readonly object[] }> }): Promise<string[]> => {
  const { rows } = await db.query('match $w isa widget, has widget-id $id; select $id;');
  return rows.map((row) => rowString(row as never, 'id') ?? '').sort();
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs the engine contract against `subject`, under `label`. */
export function describeEnginePort(label: string, subject: EnginePortSubject): void {
  const opened: TypeDBLiteDatabase[] = [];

  const openNamed = async (name: string): Promise<TypeDBLiteDatabase> => {
    const db = await TypeDBLiteDatabase.open({ name, engine: await subject.open(name) });
    opened.push(db);
    await db.define(SCHEMA);
    return db;
  };
  const open = () => openNamed(subject.name());

  describe(`the engine contract: ${label}`, () => {
    afterEach(async () => {
      for (const db of opened.splice(0)) await db.close().catch(() => undefined);
    });

    afterAll(async () => {
      await subject.cleanup?.();
    });

    describe('reading and writing', () => {
      it('inserts and reads back', async () => {
        const db = await open();
        await db.execute('insert $w isa widget, has widget-id "w1", has widget-label "first";');
        const result = await db.query('match $w isa widget, has widget-id $id, has widget-label $l; select $id, $l;');
        expect(result.rows).toHaveLength(1);
        expect(requiredRowString(result.rows[0] ?? {}, 'id')).toBe('w1');
        expect(requiredRowString(result.rows[0] ?? {}, 'l')).toBe('first');
      });

      it('answers no rows, rather than throwing, when nothing matches', async () => {
        const db = await open();
        expect((await db.query('match $w isa widget, has widget-id $id; select $id;')).rows).toEqual([]);
      });

      it('accepts its schema again on an open database, with data stored', async () => {
        const db = await open();
        await db.execute(insert('kept'));
        await db.define(SCHEMA);
        expect(await ids(db)).toEqual(['kept']);
      });

      it('is safe to persist, and finds what was written after close and reopen', async () => {
        const name = subject.name();
        const first = await openNamed(name);
        await first.execute(insert('durable'));
        await first.persist();
        await first.close();

        const second = await openNamed(name);
        expect(await ids(second)).toEqual(['durable']);
      });
    });

    describe('🔴 the guarantees (ADR-002 Decision 3): refused by the store, not by the caller', () => {
      it('refuses a duplicate @key, and the unique-constraint detector names its attribute', async () => {
        const db = await open();
        await db.execute(insert('dup'));
        let caught: unknown;
        await db.execute(insert('dup')).catch((error: unknown) => {
          caught = error;
        });
        expect(caught).toBeInstanceOf(Error);
        expect(isUniqueConstraintViolation(caught, 'widget-id')).toBe(true);
        expect(isUniqueConstraintViolation(caught, 'widget-label')).toBe(false);
        expect(await ids(db)).toEqual(['dup']);
      });

      it('stores no relation whose role player does not exist', async () => {
        const db = await open();
        await db.execute(insert('present'));
        await db.execute(
          'match $a isa widget, has widget-id "present"; $b isa widget, has widget-id "absent";\n' +
            'insert (left: $a, right: $b) isa pairing;',
        );
        expect((await db.query('match $p isa pairing; select $p;')).rows).toEqual([]);
      });

      it(`a write that leaves an instance without its @key is ${subject.differences.missingKey}`, async () => {
        const db = await open();
        const outcome = await db
          .execute('insert $w isa widget, has widget-label "no key";')
          .then(() => 'accepted' as const, () => 'refused' as const);
        expect(outcome).toBe(subject.differences.missingKey);
        const { rows } = await db.query('match $w isa widget, has widget-label $l; select $l;');
        expect(rows).toHaveLength(outcome === 'accepted' ? 1 : 0);
      });
    });

    describe('transactions', () => {
      it('commits the work and returns its result', async () => {
        const db = await open();
        const result = await db.transaction(async (tx) => {
          await tx.execute(insert('a'));
          await tx.execute(insert('b'));
          return 'done';
        });
        expect(result).toBe('done');
        expect(await ids(db)).toEqual(['a', 'b']);
      });

      it('🔴 rolls back when the work throws, and rethrows the same error', async () => {
        const db = await open();
        const boom = new Error('boom');
        await expect(
          db.transaction(async (tx) => {
            await tx.execute(insert('a'));
            throw boom;
          }),
        ).rejects.toBe(boom);
        expect(await ids(db)).toEqual([]);
      });

      it('lets the work read its own uncommitted writes through the handle', async () => {
        const db = await open();
        const seen = await db.transaction(async (tx) => {
          await tx.execute(insert('a'));
          return (await ids(tx)).length;
        });
        expect(seen).toBe(1);
      });

      it('🔴 keeps the uncommitted writes from a reader on another engine until the commit', async () => {
        const name = subject.name();
        const db = await openNamed(name);
        const reader = await openNamed(name);
        let duringTransaction: string[] = [];
        await db.transaction(async (tx) => {
          await tx.execute(insert('pending'));
          duringTransaction = await ids(reader);
        });
        expect(duringTransaction).toEqual([]);
        expect(await ids(reader)).toEqual(['pending']);
      });

      it('🔴 the producer pattern: a refused event write rolls back the state change in the same transaction', async () => {
        const db = await open();
        await db.execute(insert('event-1'));
        await expect(
          db.transaction(async (tx) => {
            await tx.execute(insert('state-1'));
            await tx.execute(insert('event-1'));
          }),
        ).rejects.toThrow();
        expect(await ids(db)).toEqual(['event-1']);
      });

      it(`after a refused statement, the transaction ${subject.differences.afterRefusalInTransaction}`, async () => {
        const db = await open();
        await db.execute(insert('taken'));
        const outcome = await db
          .transaction(async (tx) => {
            await tx.execute(insert('before'));
            await tx.execute(insert('taken')).catch(() => undefined);
            await tx.execute(insert('after'));
          })
          .then(() => 'continues' as const, () => 'ends' as const);
        expect(outcome).toBe(subject.differences.afterRefusalInTransaction);
        expect(await ids(db)).toEqual(outcome === 'continues' ? ['after', 'before', 'taken'] : ['taken']);
      });

      it('🔴 a second transaction waits for the first, so the two never interleave', async () => {
        const db = await open();
        const order: string[] = [];
        const first = db.transaction(async (tx) => {
          order.push('first:start');
          await tx.execute(insert('a'));
          await pause(40);
          order.push('first:end');
        });
        const second = db.transaction(async (tx) => {
          order.push('second:start');
          await tx.execute(insert('b'));
          order.push('second:end');
        });
        await Promise.all([first, second]);
        expect(order).toEqual(['first:start', 'first:end', 'second:start', 'second:end']);
      });

      it('🔴 a plain execute on the handle waits for an open transaction and lands after it', async () => {
        const db = await open();
        const order: string[] = [];
        const transaction = db.transaction(async (tx) => {
          await tx.execute(insert('in-transaction'));
          await pause(40);
          order.push('transaction:end');
        });
        await pause(5);
        const outsider = db.execute(insert('outside')).then(() => order.push('outside:done'));
        await Promise.all([transaction, outsider]);
        expect(order).toEqual(['transaction:end', 'outside:done']);
        expect(await ids(db)).toEqual(['in-transaction', 'outside']);
      });

      it('a rolled-back transaction does not strand the next one', async () => {
        const db = await open();
        await expect(
          db.transaction(async () => {
            throw new Error('first fails');
          }),
        ).rejects.toThrow('first fails');
        await db.transaction(async (tx) => {
          await tx.execute(insert('after'));
        });
        expect(await ids(db)).toEqual(['after']);
      });

      it('🔴 refuses (rather than hangs) when the work calls the database instead of the handle', async () => {
        const db = await open();
        await expect(
          db.transaction(async () => {
            await db.execute(insert('wrong-handle'));
          }),
        ).rejects.toThrow(/inside a transaction.*handle/i);
        expect(await ids(db)).toEqual([]);
      });

      it('🔴 refuses (rather than deadlocks) a transaction or a define started inside a transaction', async () => {
        const db = await open();
        await expect(db.transaction(async () => db.transaction(async () => undefined))).rejects.toThrow(/nested/i);
        await expect(db.transaction(async () => db.define(SCHEMA))).rejects.toThrow(/inside a transaction/i);
      });

      it('does not mistake a different database for being inside the transaction', async () => {
        const db = await open();
        const other = await open();
        await db.transaction(async () => {
          await other.execute(insert('elsewhere'));
        });
        expect(await ids(other)).toEqual(['elsewhere']);
      });

      it('🔴 a plain write queued behind a transaction never lands inside the NEXT transaction', async () => {
        const db = await open();
        const first = db.transaction(async () => {
          await pause(5);
        });
        const plain = db.execute(insert('plain'));
        const second = db
          .transaction(async (tx) => {
            await tx.execute(insert('t2'));
            throw new Error('rolls back');
          })
          .catch(() => 'rolled back');
        await Promise.all([first, second, plain]);
        expect(await ids(db)).toEqual(['plain']);
      });

      it('🔴 an interleaving of plain writes and transactions loses no acknowledged plain write', async () => {
        const db = await open();
        const acknowledged: string[] = [];
        const calls: Promise<unknown>[] = [];
        for (let i = 0; i < 30; i += 1) {
          if (i % 5 === 0) {
            calls.push(
              db
                .transaction(async (tx) => {
                  await tx.execute(insert(`t${i}`));
                  await pause(1);
                  if (i % 10 === 0) throw new Error('rolls back');
                })
                .catch(() => undefined),
            );
          } else {
            calls.push(db.execute(insert(`p${i}`)).then(() => acknowledged.push(`p${i}`)));
          }
        }
        await Promise.all(calls);
        const stored = await ids(db);
        for (const id of acknowledged) expect(stored).toContain(id);
        expect(stored).not.toContain('t0');
        expect(stored).toContain('t5');
      });

      it('🔴 the transaction handle stops working once its transaction has ended', async () => {
        const db = await open();
        let leaked!: { execute(query: string): Promise<unknown> };
        await db.transaction(async (tx) => {
          leaked = tx;
        });
        await expect(leaked.execute(insert('late'))).rejects.toThrow(/transaction has ended/i);
        expect(await ids(db)).toEqual([]);
      });

      it('a callback that outlives its transaction is an ordinary caller, not "inside" it', async () => {
        const db = await open();
        let late!: () => Promise<unknown>;
        await db.transaction(async (tx) => {
          await tx.execute(insert('in'));
          late = () => db.execute(insert('after'));
        });
        await late();
        expect(await ids(db)).toEqual(['after', 'in']);
      });

      it(`two writers inserting the same @key at once: ${subject.differences.concurrentDuplicateKey}`, async (context) => {
        if (subject.differences.concurrentDuplicateKey === 'serialized') {
          context.skip();
          return;
        }
        const name = subject.name();
        const one = await openNamed(name);
        const two = await openNamed(name);
        let bothInserted!: () => void;
        const ready = new Promise<void>((resolve) => {
          bothInserted = resolve;
        });
        let inserted = 0;
        const writer = (db: TypeDBLiteDatabase) =>
          db
            .transaction(async (tx) => {
              try {
                await tx.execute(insert('raced'));
              } finally {
                // Counted either way, so a writer refused at its insert never leaves the other waiting.
                inserted += 1;
                if (inserted === 2) bothInserted();
              }
              await ready;
            })
            .then(() => 'committed', () => 'refused');
        const outcomes = (await Promise.all([writer(one), writer(two)])).sort();
        const { rows } = await one.query('match $w isa widget, has widget-id "raced"; select $w;');
        if (subject.differences.concurrentDuplicateKey === 'both-commit') {
          expect(outcomes).toEqual(['committed', 'committed']);
          expect(rows).toHaveLength(2);
        } else {
          expect(outcomes).toEqual(['committed', 'refused']);
          expect(rows).toHaveLength(1);
        }
      });
    });
  });
}
