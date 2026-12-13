import { describeEnginePort } from '../../node-host/test/engine-port.contract.js';
import { TypeDBServerEngine } from '../src/index.js';
import { address, deleteDatabases, password, username } from './server.js';

/**
 * The engine contract on a live TypeDB server: the same suite `node-host` runs on TypeDBLite's own engine in every
 * test run (ADR-002 Decision 3, ADR-019 D6).
 *
 *   TYPEDB_URL=http://localhost:8000 npm exec nx -- run typedblite-typedb-server:test-server
 *
 * Never part of `test`. `.github/workflows/typedb-server.yml` runs it against TypeDB 3.10.4 in a service container.
 * Each run makes databases named `contract_<pid>_<n>` and deletes them when it ends.
 */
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
  cleanup: () => deleteDatabases(made),
  differences: {
    missingKey: 'refused',
    afterRefusalInTransaction: 'ends',
    concurrentDuplicateKey: 'both-commit',
  },
});
