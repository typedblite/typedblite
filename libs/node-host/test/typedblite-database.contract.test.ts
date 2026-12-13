import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createSqliteEngine } from '../src/typedblite-database.js';
import { describeEnginePort } from './engine-port.contract.js';

/**
 * The engine contract on the default engine, TypeDBLite's own, in every test run: file-backed, so that close and
 * reopen find what was written. The same suite runs on a TypeDB server in `typedblite-typedb-server:test-server`.
 */
const directory = mkdtempSync(join(tmpdir(), 'typedblite-engine-contract-'));
let count = 0;

describeEnginePort('TypeDBLite (SqliteEngine)', {
  name: () => `contract-${(count += 1)}`,
  open: (name) => createSqliteEngine(join(directory, `${name}.db`)),
  cleanup: async () => rmSync(directory, { recursive: true, force: true }),
  differences: {
    missingKey: 'accepted',
    afterRefusalInTransaction: 'continues',
    concurrentDuplicateKey: 'serialized',
  },
});
