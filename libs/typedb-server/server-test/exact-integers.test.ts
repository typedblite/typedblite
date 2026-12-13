import { afterAll, describe, expect, it } from 'vitest';

import { TypeDBServerEngine } from '../src/index.js';
import { address, deleteDatabases, password, username } from './server.js';

/**
 * What only the adapter's own client does, checked on a live server: an integer past 2^53 comes back exactly, where
 * `@typedb/driver-http` 3.10.0 read 9007199254740993 as 9007199254740992 (Phase 01; ADR-019 D2, as amended).
 */
const database = `exact_${process.pid}`;

afterAll(() => deleteDatabases([database]));

describe('a TypeDB server through the adapter’s own client', () => {
  it('answers integers past ±2^53, stored and computed, exactly', async () => {
    const engine = await TypeDBServerEngine.connect({ address, database, username, password, createDatabase: 'if-missing' });
    try {
      // Owned, because TypeDB 3 removes an attribute that nothing owns unless its type is @independent.
      await engine.define('define attribute big, value integer; entity holder, owns big @card(0..);');
      await engine.execute('insert $h isa holder, has big 9007199254740993, has big -9223372036854775807;');

      const stored = await engine.query('match $h isa holder, has big $a; select $a;');
      expect(stored.rows.map((row) => row['a']?.asString()).sort()).toEqual(['-9223372036854775807', '9007199254740993']);

      const computed = await engine.query('match let $n = 9007199254740993 + 2; select $n;');
      expect(computed.rows[0]?.['n']?.asString()).toBe('9007199254740995');
    } finally {
      await engine.close();
    }
  });
});
