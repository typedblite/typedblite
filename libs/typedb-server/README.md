# @typedblite/typedb-server

TypeDBLite's **engine adapter for a TypeDB 3.x server**: the engine port `@typedblite/node-host`'s database handle
takes, reached over TypeDB's HTTP API with its own small client over `fetch` (ADR-019).

```bash
npm install @typedblite/node-host @typedblite/typedb-server
```

Node 22.16 or later, tested against TypeDB 3.10.4. The guide is
[On a TypeDB server](../../docs/guides/embedding-the-runtime.md#on-a-typedb-server); what differs from a local store is
also in [Known limitations](../../docs/guides/known-limitations.md#on-a-typedb-server).

```ts
import { TypeDBLiteDatabase, requiredRowString } from '@typedblite/node-host';
import { TypeDBServerEngine } from '@typedblite/typedb-server';

const engine = await TypeDBServerEngine.connect({
  address: 'http://localhost:8000',
  database: 'inventory',
  username: 'admin',
  password: process.env.TYPEDB_PASSWORD ?? '',
  createDatabase: 'if-missing', // the default, 'never', refuses a database that is not there
});
const database = await TypeDBLiteDatabase.open({ name: 'inventory', engine });

await database.define('define attribute code, value string; entity item, owns code @key;');
await database.execute('insert $i isa item, has code "a";');
const { rows } = await database.query('match $i isa item, has code $c; select $c;');
rows.map((row) => requiredRowString(row, 'c')); // ['a']

await database.transaction(async (tx) => {
  await tx.execute('insert $i isa item, has code "b";');
  await tx.execute('insert $i isa item, has code "c";');
}); // both, or neither

await database.close(); // the database stays on the server
```

## What it does

- **`TypeDBServerEngine.connect`** signs in, checks the database, and creates it only on `createDatabase:
  'if-missing'` (ADR-019 D4).
- **`define`, `execute` and `query`** each run as one query in a transaction of their own, committed in the same
  call, so a constraint TypeDB checks at commit (a missing `@key`) is that call's error.
- **`transaction(work)`** runs every `execute` and `query` the work makes in one TypeDB write transaction (a read
  sees the transaction's own writes), committed when the work resolves and closed unsaved when it throws. A refusal
  TypeDB raises at commit is `transaction`'s error. 🔴 A refused statement closes TypeDB's transaction, so every
  later statement in it is refused and nothing commits, even if the work caught the refusal
  (`typedb.transaction-failed`). A transaction past `transactionTimeoutMs` (TypeDB's default is five minutes) fails
  with `typedb.transaction-expired`. A call from outside the work, while it runs, is a one-shot query of its own.
- **Every request is bounded** by `requestTimeoutMs` (default five minutes): a server that stops answering fails
  the call with `typedb.timeout` instead of hanging it.
- **Integers are exact** past ±2^53: the client reads each one from its digits, so `9007199254740993` comes back as
  `9007199254740993`.
- **Every query lifts TypeDB's answer limit** (10,000 rows by default) by passing `ANSWER_COUNT_LIMIT`. If TypeDB
  still cuts an answer short, the call throws rather than returning part of it (ADR-019 D10).
- **Cells** offer what TypeDBLite's do: `asString`, `asInteger`, `asDouble`, the `is*` tests, `type`, `label`,
  `iidHex` (TypeDB's own iid) and `toString`. A value's text is the text TypeDBLite holds for the same value, so
  `rowString` and `rowNumber` read the same answer on both engines (ADR-019 D3). `iid` throws: a server has no
  numeric iid.
- **Facts and errors** look like the runtime's: `execute` and `query` report `typedblite.wrote` and
  `typedblite.projected`, marked `source: 'typedb'`. A refusal is thrown with TypeDB's own message and a diagnostic:
  a parse error as `typedblite.parse-failed`, anything else as `typedb.<code>` (`typedb.CNT9` for a duplicate key,
  which `isUniqueConstraintViolation` recognises). The adapter's own refusals are in `TypeDBServerDiagnosticCode`.
  No password or token appears in a message.
- **`close` never deletes the database**, and closes any transaction still open without committing it. `persist`
  does nothing: the server committed each write when it ran.

## Differences from a local store

Measured against TypeDB 3.10.4; the full list is in the
[guide](../../docs/guides/embedding-the-runtime.md#what-differs-from-a-local-store):

- 🔴 **One writer per database.** One engine runs its writes one at a time, so a duplicate `@key` is refused within a
  process; two processes writing to one database can both commit the same key.
- An `owns` without a cardinality is `@card(0..1)` on TypeDB: a second value fails at commit.
- A `fetch`'s documents come back as TypeDB gives them (`"12.3dec"`, nanoseconds, UTC as `+00:00`).
- No change log, so no replication, change stream or full-text search.

## Testing

`nx test typedblite-typedb-server` needs no server: every spec runs on a stubbed client or a stubbed `fetch`. The
manual **TypeDB server** workflow (`.github/workflows/typedb-server.yml`) runs TypeDB 3.10.4 as a service container
and records what the server does where the adapter depends on it (`tools/typedb-server-checks.mjs`). Its
`engine-contract` job runs `nx run typedblite-typedb-server:test-server`, which needs `TYPEDB_URL`: the engine
contract suite `node-host` runs on TypeDBLite's own engine, run here on the server, and the checks only this client
makes (exact integers).

### By hand

`npm run dev:typedb` starts TypeDB 3.10.4 in Docker (container `typedblite-dev-typedb`, data kept in a volume), builds
this package with the stores, and serves the data store's HTTP API on `http://localhost:3400/api/data-store/help` with
both stores on that server. It watches this package, the engine, `node-host`, the three store contexts and their schema
files, and restarts the data store after each rebuild, so an edit can be tried with `curl` straight away. `-- --fresh`
deletes the dev database first (for a schema change TypeDB refuses on the old one), `-- --no-watch` serves without
watching, `-- --stop` stops the container, and `-- --site` also runs the website's dev server, whose playground then runs a
program on this TypeDB as well as in the browser ([the playground's README](../../apps/playground/README.md#on-a-typedb-server-in-development)). The settings are at the top of
[tools/dev-typedb.mjs](../../tools/dev-typedb.mjs); with `TYPEDB_URL` set it uses that server and leaves Docker alone.
