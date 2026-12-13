import { describe, expect, it } from 'vitest';

import { TypeDBLiteDatabase, type EmbeddedDatabase } from '../src/typedblite-database.js';

/**
 * `TypeDBLiteDatabase.transaction` on an engine that cannot run one: a refusal, never a silent non-atomic run.
 *
 * Everything a transaction must do on an engine that can (commit, roll back, serialize on one handle, refuse
 * re-entry) is the engine contract, `engine-port.contract.ts`, which runs on every engine.
 */
describe('TypeDBLiteDatabase.transaction', () => {
  it('🔴 refuses on an engine with no transaction capability, and never runs the work', async () => {
    const engine: EmbeddedDatabase = {
      define: async () => undefined,
      execute: async () => undefined,
      query: async () => ({ rows: [] }),
      persist: async () => undefined,
      close: async () => undefined,
    };
    const db = await TypeDBLiteDatabase.open({ name: 'no-txn', engine });
    let ran = false;

    await expect(
      db.transaction(async () => {
        ran = true;
      }),
    ).rejects.toThrow(/does not support transactions/i);

    expect(ran).toBe(false);
  });
});
