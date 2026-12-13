import { afterAll, describe, expect, it } from 'vitest';

import { TypeDBServerEngine } from '../src/index.js';
import { address, deleteDatabases, password, username } from './server.js';

/**
 * One write at a time per engine (ADR-019, Amendment: Phase 03), checked on a live server. Two engines inserting the same
 * `@key` at once both commit on TypeDB 3.10.4 (the contract suite's `'both-commit'`); two writes on **one** engine run in
 * turn, so the second sees the first's key and TypeDB refuses it.
 */
const database = `one_writer_${process.pid}`;

afterAll(() => deleteDatabases([database]));

describe('a TypeDB server through one engine', () => {
  it('refuses the second of two concurrent writers of the same @key', async () => {
    const engine = await TypeDBServerEngine.connect({ address, database, username, password, createDatabase: 'if-missing' });
    try {
      await engine.define('define attribute widget-id, value string; entity widget, owns widget-id @key;');
      let count = 0;
      const writer = () =>
        engine
          .transaction(async () => {
            count += 1;
            await engine.execute('insert $w isa widget, has widget-id "raced";');
          })
          .then(
            () => 'committed',
            () => 'refused',
          );
      const first = writer();
      const second = writer();
      // The second transaction cannot start while the first is open, so the first commits without waiting for it.
      expect(await first).toBe('committed');
      expect(await second).toBe('refused');
      expect(count).toBe(2);
      const { rows } = await engine.query('match $w isa widget, has widget-id "raced"; select $w;');
      expect(rows).toHaveLength(1);
    } finally {
      await engine.close();
    }
  });

  it('refuses the second of two concurrent one-shot inserts of the same @key', async () => {
    const engine = await TypeDBServerEngine.connect({ address, database, username, password, createDatabase: 'if-missing' });
    try {
      const outcomes = await Promise.all(
        [0, 1].map(() =>
          engine.execute('insert $w isa widget, has widget-id "one-shot";').then(
            () => 'committed',
            () => 'refused',
          ),
        ),
      );
      expect(outcomes).toEqual(['committed', 'refused']);
      const { rows } = await engine.query('match $w isa widget, has widget-id "one-shot"; select $w;');
      expect(rows).toHaveLength(1);
    } finally {
      await engine.close();
    }
  });
});
