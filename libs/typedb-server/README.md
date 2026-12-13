# @typedblite/typedb-server

TypeDBLite's **engine adapter for a TypeDB 3.x server**: the engine port `@typedblite/node-host`'s database handle
takes, reached over TypeDB's HTTP API through TypeDB's own driver, `@typedb/driver-http` (ADR-019).

> **Not published yet.** This package is being built in the
> [TypeDB server adapter](../../docs/planning/typedb-server-adapter/typedb-server-adapter.feature.md) feature. It is
> `private` until that feature's Phase 04 adds it to the release, with its guide section and known limitations.
> Transactions come in Phase 02: until then `database.transaction(...)` is refused by name.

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

await database.close(); // the database stays on the server
```

## What it does

- **`TypeDBServerEngine.connect`** signs in, checks the database, and creates it only on `createDatabase:
  'if-missing'` (ADR-019 D4).
- **`define`, `execute` and `query`** each run as one query in a transaction of their own, committed in the same
  call, so a constraint TypeDB checks at commit (a missing `@key`) is that call's error.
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
- **`close` never deletes the database.** `persist` does nothing: the server committed each write when it ran.

## Differences from a local store

Measured against TypeDB 3.10.4 (Phase 01; the full list goes into the guide in Phase 04):

- An `owns` without a cardinality is `@card(0..1)` on TypeDB: a second value fails at commit.
- Two writers that insert the same `@key` value at the same time can both commit.
- An integer past ±2^53 is refused: the driver has already rounded it.
- A `fetch`'s documents come back as TypeDB gives them (`"12.3dec"`, nanoseconds, UTC as `+00:00`).

## Testing

`nx test typedblite-typedb-server` needs no server: every spec runs on a stubbed client or a stubbed `fetch`. The
manual **TypeDB server** workflow (`.github/workflows/typedb-server.yml`) runs TypeDB 3.10.4 as a service container
and records what the server does where the adapter depends on it (`tools/typedb-server-checks.mjs`).
