import { TypeDBHttpDriver } from '@typedb/driver-http';

import { describeEnginePort } from '../../node-host/test/engine-port.contract.js';
import { TypeDBServerEngine } from '../src/index.js';

/**
 * The engine contract on a live TypeDB server: the same suite `node-host` runs on TypeDBLite's own engine in every
 * test run (ADR-002 Decision 3, ADR-019 D6).
 *
 *   TYPEDB_URL=http://localhost:8000 npm exec nx -- run typedblite-typedb-server:test-server
 *
 * Never part of `test`. `.github/workflows/typedb-server.yml` runs it against TypeDB 3.10.4 in a service container.
 * Each run makes databases named `contract_<pid>_<n>` and deletes them when it ends.
 *
 * @privateRemarks
 * 🔴 **No server, no pass.** Without `TYPEDB_URL` this file fails instead of skipping: a target whose only job is to
 * prove the adapter against a server must never go green without one.
 */
const address = process.env['TYPEDB_URL'];
if (!address) {
  throw new Error('test-server runs the engine contract against a TypeDB server: set TYPEDB_URL (http://localhost:8000).');
}
const username = process.env['TYPEDB_USERNAME'] ?? 'admin';
const password = process.env['TYPEDB_PASSWORD'] ?? 'password';

const made: string[] = [];
let count = 0;

describeEnginePort('a TypeDB server (TypeDBServerEngine)', {
  name: () => {
    count += 1;
    const name = `contract_${process.pid}_${count}`;
    made.push(name);
    return name;
  },
  open: (database) => TypeDBServerEngine.connect({ address, database, username, password, createDatabase: 'if-missing' }),
  // The adapter never deletes a database (ADR-019), so the suite cleans up with TypeDB's driver itself.
  cleanup: async () => {
    const driver = new TypeDBHttpDriver({ username, password, addresses: [address] });
    for (const name of made) await driver.deleteDatabase(name);
  },
  differences: {
    missingKey: 'refused',
    afterRefusalInTransaction: 'ends',
    concurrentDuplicateKey: 'both-commit',
  },
});
