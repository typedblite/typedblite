#!/usr/bin/env node
// The live-server checks of ADR-019 ("Checks left for a live server"), run against a real TypeDB.
//
//   TYPEDB_URL=http://localhost:8000 node tools/typedb-server-checks.mjs [--out results.json]
//
// It needs a TypeDB 3.x server with its HTTP API on (`docker run -p 8000:8000 typedb/typedb:3.10.4`), and, for
// check 6, a build of the graph and document store infrastructure (`npm exec nx -- run-many -t build -p
// graph-store-infrastructure document-store-infrastructure`). `.github/workflows/typedb-server.yml` runs it by hand.
//
// 🔴 It records what the server answers; it asserts nothing. Every request's status and body is kept, so a result
// can be read back without running it again. It exits non-zero only when the server cannot be reached at all.
// Each check uses databases of its own, named `checks_<pid>_…`, and deletes them when it is done.
//
// It speaks the HTTP API with plain `fetch`, not the driver the adapter will use (ADR-019 D2), so that what it
// records is the server's own answer and not the driver's reading of it.

import { writeFile, appendFile } from 'node:fs/promises';

const URL_BASE = (process.env.TYPEDB_URL ?? 'http://localhost:8000').replace(/\/$/, '');
const USERNAME = process.env.TYPEDB_USERNAME ?? 'admin';
const PASSWORD = process.env.TYPEDB_PASSWORD ?? 'password';
const OUT = (() => {
  const index = process.argv.indexOf('--out');
  return index > 0 ? process.argv[index + 1] : undefined;
})();
const PREFIX = `checks_${process.pid}`;

let token;

/** One request: its status and its parsed body (or text), never thrown on an HTTP error. */
async function http(method, path, body) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${URL_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    return { status: 0, body: String(error?.cause ?? error) };
  }
  const text = await response.text();
  let parsed = text;
  try {
    parsed = text === '' ? undefined : JSON.parse(text);
  } catch {
    // Not JSON: keep the text.
  }
  return { status: response.status, body: parsed };
}

async function signIn() {
  const { status, body } = await http('POST', '/v1/signin', { username: USERNAME, password: PASSWORD });
  if (status !== 200) return false;
  token = body.token;
  return true;
}

/** An answer as kept in the record: the rows' count instead of the rows, and every other field as it came. */
function summary(result) {
  const { status, body } = result;
  if (!body || typeof body !== 'object' || !('answers' in body)) return { status, body };
  // `query` is the server's structure of the query it ran: long, and not what is being checked.
  const { answers, query: _structure, ...rest } = body;
  return { status, ...rest, answerCount: Array.isArray(answers) ? answers.length : answers };
}

async function createDatabase(name) {
  return http('POST', `/v1/databases/${name}`);
}

async function deleteDatabase(name) {
  return http('DELETE', `/v1/databases/${name}`);
}

async function oneShot(database, transactionType, query, extra = {}) {
  return http('POST', '/v1/query', { databaseName: database, transactionType, query, commit: transactionType !== 'read', ...extra });
}

async function open(database, transactionType, transactionOptions) {
  const result = await http('POST', '/v1/transactions/open', {
    databaseName: database,
    transactionType,
    ...(transactionOptions ? { transactionOptions } : {}),
  });
  return { result, id: result.body?.transactionId };
}

async function inTransaction(id, query, queryOptions) {
  return http('POST', `/v1/transactions/${id}/query`, { query, ...(queryOptions ? { queryOptions } : {}) });
}

const commit = (id) => http('POST', `/v1/transactions/${id}/commit`);
const close = (id) => http('POST', `/v1/transactions/${id}/close`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A database with `schema` defined, for one check. Returns its name. */
async function scratch(suffix, schema) {
  const name = `${PREFIX}_${suffix}`;
  await deleteDatabase(name);
  const created = await createDatabase(name);
  if (created.status >= 300) throw new Error(`could not create ${name}: ${JSON.stringify(created)}`);
  if (schema) {
    const defined = await oneShot(name, 'schema', schema);
    if (defined.status >= 300) throw new Error(`could not define ${name}: ${JSON.stringify(defined)}`);
  }
  return name;
}

async function count(database, match) {
  const result = await oneShot(database, 'read', `${match} reduce $c = count;`);
  const value = result.body?.answers?.[0]?.data?.c?.value;
  return value === undefined ? summary(result) : value;
}

const PEOPLE = `
define
  attribute id, value string;
  attribute name, value string;
  entity person, owns id @key, owns name;
`;

// ── Check 1: the error code and message for each key violation (D11's detector) ────────────────────────────────────

async function keyViolations() {
  const db = await scratch('keys', PEOPLE);
  const out = {};
  await oneShot(db, 'write', 'insert $p isa person, has id "a", has name "first";');

  out.duplicateKeyOneShot = summary(await oneShot(db, 'write', 'insert $p isa person, has id "a", has name "second";'));
  {
    const tx = await open(db, 'write');
    out.duplicateKeyInTransaction = {
      query: summary(await inTransaction(tx.id, 'insert $p isa person, has id "a";')),
      commit: summary(await commit(tx.id)),
    };
  }

  out.missingKeyOneShot = summary(await oneShot(db, 'write', 'insert $p isa person, has name "keyless";'));
  {
    const tx = await open(db, 'write');
    out.missingKeyInTransaction = {
      query: summary(await inTransaction(tx.id, 'insert $p isa person, has name "keyless";')),
      commit: summary(await commit(tx.id)),
    };
  }

  out.twoKeysOneShot = summary(await oneShot(db, 'write', 'insert $p isa person, has id "b", has id "c";'));
  {
    const tx = await open(db, 'write');
    out.twoKeysInTransaction = {
      query: summary(await inTransaction(tx.id, 'insert $p isa person, has id "d", has id "e";')),
      commit: summary(await commit(tx.id)),
    };
  }

  // The same `@key` value on two instances of different owner types: TypeDB's key is per owner, TypeDBLite's is per
  // attribute type (the feature document's "@key scope").
  await oneShot(db, 'schema', 'define entity pet, owns id @key;');
  out.sameKeyValueOtherOwnerType = summary(await oneShot(db, 'write', 'insert $q isa pet, has id "a";'));
  out.peopleKept = await count(db, 'match $p isa person;');
  await deleteDatabase(db);
  return out;
}

// ── Check 2: lifting answerCountLimit, and what a truncated answer carries (D10) ──────────────────────────────────

async function answerLimit() {
  const db = await scratch('limit', 'define attribute n, value integer; entity item, owns n;');
  // 101 items, so a two-variable match answers 101 × 101 = 10,201 rows: just past the default of 10,000.
  const inserts = Array.from({ length: 101 }, (_, i) => `$i${i} isa item, has n ${i};`).join(' ');
  const inserted = await oneShot(db, 'write', `insert ${inserts}`);
  const pairs = 'match $a isa item; $b isa item;';
  const out = { inserted: summary(inserted), expectedRows: 101 * 101 };
  const variants = {
    noOptions: undefined,
    limit50: { answerCountLimit: 50 },
    limitNull: { answerCountLimit: null },
    limit1e6: { answerCountLimit: 1_000_000 },
    limitU32Max: { answerCountLimit: 4_294_967_295 },
    limitMaxSafeInteger: { answerCountLimit: Number.MAX_SAFE_INTEGER },
    limitZero: { answerCountLimit: 0 },
  };
  out.oneShot = {};
  for (const [name, queryOptions] of Object.entries(variants)) {
    out.oneShot[name] = summary(await oneShot(db, 'read', pairs, queryOptions === undefined ? {} : { queryOptions }));
  }
  const tx = await open(db, 'read');
  out.inTransaction = {
    noOptions: summary(await inTransaction(tx.id, pairs)),
    limit50: summary(await inTransaction(tx.id, pairs, { answerCountLimit: 50 })),
    limitNull: summary(await inTransaction(tx.id, pairs, { answerCountLimit: null })),
    limit1e6: summary(await inTransaction(tx.id, pairs, { answerCountLimit: 1_000_000 })),
  };
  await close(tx.id);
  // A write that answers rows: is it cut too, and is the write still made?
  const write = await oneShot(db, 'write', 'match $a isa item; $b isa item; insert $x isa item, has n -1;', {
    queryOptions: { answerCountLimit: 50 },
  });
  out.writeAnsweringRowsLimit50 = { result: summary(write), itemsAfter: await count(db, 'match $x isa item;') };
  // A fetch (documents) answer under a limit.
  out.fetchLimit50 = summary(
    await oneShot(db, 'read', 'match $a isa item; $b isa item; fetch { "n": $a.n };', { queryOptions: { answerCountLimit: 50 } }),
  );
  await deleteDatabase(db);
  return out;
}

// ── Check 3: `commit: true` on /v1/query, for a read and for a write that fails at commit ─────────────────────────

async function oneShotCommit() {
  const db = await scratch('oneshot', PEOPLE);
  const out = {};
  out.readWithCommitTrue = summary(await http('POST', '/v1/query', { databaseName: db, transactionType: 'read', query: 'match $p isa person;', commit: true }));
  out.readWithCommitFalse = summary(await http('POST', '/v1/query', { databaseName: db, transactionType: 'read', query: 'match $p isa person;', commit: false }));
  out.writeWithCommitFalse = summary(await http('POST', '/v1/query', { databaseName: db, transactionType: 'write', query: 'insert $p isa person, has id "uncommitted";', commit: false }));
  out.peopleAfterCommitFalse = await count(db, 'match $p isa person;');
  out.writeWithCommitOmitted = summary(await http('POST', '/v1/query', { databaseName: db, transactionType: 'write', query: 'insert $p isa person, has id "omitted";' }));
  out.peopleAfterCommitOmitted = await count(db, 'match $p isa person;');
  out.writeFailingAtCommit = summary(await oneShot(db, 'write', 'insert $p isa person, has name "keyless";'));
  out.peopleAfterFailedCommit = await count(db, 'match $p isa person;');
  out.schemaWithCommitTrue = summary(await oneShot(db, 'schema', 'define attribute extra, value string;'));
  out.parseError = summary(await oneShot(db, 'read', 'match $p isa;'));
  out.unknownType = summary(await oneShot(db, 'read', 'match $p isa nobody;'));
  out.unknownDatabase = summary(await oneShot(`${PREFIX}_missing`, 'read', 'match $p isa person;'));
  await deleteDatabase(db);
  return out;
}

// ── Check 4: a commit conflict between two write transactions ─────────────────────────────────────────────────────

async function commitConflict() {
  const db = await scratch('conflict', PEOPLE);
  await oneShot(db, 'write', 'insert $p isa person, has id "p1", has name "n0";');
  const out = {};

  async function race(label, first, second) {
    const t1 = await open(db, 'write');
    const t2 = await open(db, 'write');
    const q1 = summary(await inTransaction(t1.id, first));
    const q2 = summary(await inTransaction(t2.id, second));
    const c1 = summary(await commit(t1.id));
    const c2 = summary(await commit(t2.id));
    out[label] = { firstQuery: q1, secondQuery: q2, firstCommit: c1, secondCommit: c2 };
  }

  await race(
    'deleteVersusHas',
    'match $p isa person, has id "p1"; delete $p;',
    'match $p isa person, has id "p1"; insert $p has name "n2";',
  );
  await oneShot(db, 'write', 'insert $p isa person, has id "p2", has name "n0";');
  await race('sameKeyInsertedTwice', 'insert $p isa person, has id "same";', 'insert $p isa person, has id "same";');
  await race(
    'sameOwnershipDeletedTwice',
    'match $p isa person, has id "p2", has name $n; delete has $n of $p;',
    'match $p isa person, has id "p2", has name $n; delete has $n of $p;',
  );
  await race('bothDeleteSameEntity', 'match $p isa person, has id "p2"; delete $p;', 'match $p isa person, has id "p2"; delete $p;');
  out.peopleKept = await count(db, 'match $p isa person;');
  out.peopleWithIdSame = await count(db, 'match $p isa person, has id "same";');
  // The same key from two concurrent transactions, again in a fresh database, and once with the second query sent
  // after the first transaction committed.
  const fresh = await scratch('conflict_fresh', PEOPLE);
  {
    const t1 = await open(fresh, 'write');
    const t2 = await open(fresh, 'write');
    const q1 = summary(await inTransaction(t1.id, 'insert $p isa person, has id "k";'));
    const q2 = summary(await inTransaction(t2.id, 'insert $p isa person, has id "k";'));
    out.sameKeyFreshDatabase = { q1, q2, c1: summary(await commit(t1.id)), c2: summary(await commit(t2.id)) };
    const t3 = await open(fresh, 'write');
    const t4 = await open(fresh, 'write');
    const q3 = summary(await inTransaction(t3.id, 'insert $p isa person, has id "m";'));
    const c3 = summary(await commit(t3.id));
    const q4 = summary(await inTransaction(t4.id, 'insert $p isa person, has id "m";'));
    out.sameKeySecondQueryAfterFirstCommit = { q3, c3, q4, c4: summary(await commit(t4.id)) };
    out.freshOwnersOfK = await count(fresh, 'match $p isa person, has id "k";');
    out.freshOwnersOfM = await count(fresh, 'match $p isa person, has id "m";');
    const later = await oneShot(fresh, 'write', 'insert $p isa person, has id "k";');
    out.sameKeyAfterBothCommitted = summary(later);
  }
  await deleteDatabase(fresh);
  await deleteDatabase(db);
  return out;
}

// ── Check 5: a transaction past its timeout ───────────────────────────────────────────────────────────────────────

async function transactionTimeout() {
  const db = await scratch('timeout', PEOPLE);
  const out = {};
  const write = await open(db, 'write', { transactionTimeoutMillis: 1500 });
  out.openWrite = summary(write.result);
  out.queryBeforeTimeout = summary(await inTransaction(write.id, 'insert $p isa person, has id "early";'));
  await sleep(3500);
  out.queryAfterTimeout = summary(await inTransaction(write.id, 'insert $p isa person, has id "late";'));
  out.commitAfterTimeout = summary(await commit(write.id));
  out.closeAfterTimeout = summary(await close(write.id));
  out.peopleKept = await count(db, 'match $p isa person;');

  const read = await open(db, 'read', { transactionTimeoutMillis: 1500 });
  await sleep(3500);
  out.readQueryAfterTimeout = summary(await inTransaction(read.id, 'match $p isa person;'));

  // A transaction id that never existed, for comparison.
  out.unknownTransaction = summary(await inTransaction('00000000-0000-0000-0000-000000000000', 'match $p isa person;'));
  await deleteDatabase(db);
  return out;
}

// ── Checks 6 and 7: the stores' schemas and repository queries, unchanged; their schemas re-defined on reopen ────

/** A cell with what node-host's row readers use, read from TypeDB's concept JSON. A probe's, not the adapter's. */
function cell(concept) {
  const kind = concept.kind;
  const hasValue = kind === 'attribute' || kind === 'value';
  const value = concept.value;
  return {
    concept,
    asString() {
      if (!hasValue || typeof value !== 'string') throw new Error(`Cannot extract string from ${kind}`);
      return value;
    },
    asInteger() {
      if (!hasValue || typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`Cannot extract integer from ${kind}`);
      return value;
    },
    asDouble() {
      if (!hasValue || typeof value !== 'number') throw new Error(`Cannot extract double from ${kind}`);
      return value;
    },
    toString: () => (hasValue ? String(value) : (concept.iid ?? concept.label ?? kind)),
  };
}

/** The engine port over plain HTTP, recording every statement it is given and what the server answered. */
class ProbeEngine {
  constructor(database, log) {
    this.database = database;
    this.log = log;
    this.transactionId = undefined;
  }

  async run(transactionType, query) {
    const result =
      this.transactionId === undefined
        ? await oneShot(this.database, transactionType, query, { queryOptions: { answerCountLimit: 1_000_000 } })
        : await inTransaction(this.transactionId, query, { answerCountLimit: 1_000_000 });
    const entry = { query: query.replace(/\s+/g, ' ').trim(), inTransaction: this.transactionId !== undefined, ...summary(result) };
    this.log.push(entry);
    if (result.status >= 300) {
      const error = new Error(result.body?.message ?? `HTTP ${result.status}`);
      error.code = result.body?.code;
      throw error;
    }
    return result.body;
  }

  rows(body) {
    if (body?.answerType !== 'conceptRows') return [];
    return (body.answers ?? []).map((answer) => {
      const row = {};
      for (const [variable, concept] of Object.entries(answer.data)) if (concept) row[variable] = cell(concept);
      return row;
    });
  }

  async define(schema) {
    await this.run('schema', schema);
    return { diagnostics: [] };
  }

  async execute(query) {
    await this.run('write', query);
    return { diagnostics: [] };
  }

  async query(query) {
    return { rows: this.rows(await this.run('read', query)) };
  }

  async persist() {}

  async close() {}

  async transaction(work) {
    const opened = await open(this.database, 'write');
    if (!opened.id) throw new Error(`could not open a transaction: ${JSON.stringify(opened.result)}`);
    this.transactionId = opened.id;
    try {
      const value = await work();
      const committed = await commit(opened.id);
      this.log.push({ query: '(commit)', ...summary(committed) });
      if (committed.status >= 300) throw new Error(committed.body?.message ?? `commit failed: HTTP ${committed.status}`);
      return value;
    } catch (error) {
      await close(opened.id);
      throw error;
    } finally {
      this.transactionId = undefined;
    }
  }
}

/** Run one repository call, keeping its result or its error, and the statements it sent. */
async function step(steps, log, label, call, inspect = (value) => value) {
  const from = log.length;
  try {
    const value = await call();
    steps.push({ step: label, ok: true, result: inspect(value), statements: log.slice(from) });
  } catch (error) {
    steps.push({ step: label, ok: false, error: { name: error?.name, code: error?.code, message: String(error?.message ?? error) }, statements: log.slice(from) });
  }
}

/** The store's schema with `@card(0..)` on each repeated attribute: TypeDB's `owns` is `@card(0..1)` unless told. */
function repeatedAttributesCarded(schema, attributes) {
  let carded = schema;
  for (const attribute of attributes) carded = carded.replace(new RegExp(`owns ${attribute}(?=[,;])`), `owns ${attribute} @card(0..)`);
  return carded;
}

async function graphStore(nodeHost, variant) {
  const graph = await import('@typedblite/graph-store-infrastructure');
  const name = `${PREFIX}_graph_${variant.name}`;
  const schema = variant.schema(graph.readGraphStoreSchema());
  const openStore = () => nodeHost.openSchemaDatabase({ name, engine }, schema);
  await deleteDatabase(name);
  await createDatabase(name);
  const log = [];
  const steps = [];
  const engine = new ProbeEngine(name, log);
  let database;
  await step(steps, log, 'open (define the schema)', async () => {
    ({ database } = await openStore());
  });
  if (!database) return { steps };
  const repository = new graph.TypeDBLiteGraphRepository(database);
  await step(steps, log, 'createGraph g1', () => repository.createGraph({ graphId: 'g1', graphName: 'First' }));
  await step(steps, log, 'createGraph g1 again (a duplicate)', () => repository.createGraph({ graphId: 'g1', graphName: 'Again' }));
  steps.at(-1).detector = { errorName: steps.at(-1).error?.name, isDuplicateGraphError: steps.at(-1).error?.name === 'DuplicateGraphError' };
  await step(steps, log, 'addNode n1 (facets, revision)', () =>
    repository.addNode({ nodeId: 'n1', graphId: 'g1', label: 'One', facets: [{ name: 'status', value: 'accepted' }], revision: '1-abc' }),
  );
  await step(steps, log, 'addNode n2', () => repository.addNode({ nodeId: 'n2', graphId: 'g1', label: 'Two' }));
  await step(steps, log, 'addNode n3 (two facets)', () =>
    repository.addNode({ nodeId: 'n3', graphId: 'g1', label: 'Three', facets: [{ name: 'status', value: 'draft' }, { name: 'owner', value: 'dave' }] }),
  );
  await step(steps, log, 'addNode n1 again (a duplicate)', () => repository.addNode({ nodeId: 'n1', graphId: 'g1', label: 'Dup' }));
  await step(steps, log, 'connect e1 n1→n2 (labelled)', () => repository.connect({ edgeId: 'e1', sourceNodeId: 'n1', targetNodeId: 'n2', label: 'links' }));
  await step(steps, log, 'connect e2 n2→n1', () => repository.connect({ edgeId: 'e2', sourceNodeId: 'n2', targetNodeId: 'n1' }));
  await step(steps, log, 'findGraph g1', () => repository.findGraph('g1'));
  await step(steps, log, 'nodesOf g1', () => repository.nodesOf('g1'));
  await step(steps, log, 'edgesOf g1', () => repository.edgesOf('g1'));
  await step(steps, log, 'listGraphs', () => repository.listGraphs({}));
  await step(steps, log, 'updateNode n1', () => repository.updateNode({ nodeId: 'n1', graphId: 'g1', label: 'One again', facets: [{ name: 'status', value: 'superseded' }] }));
  await step(steps, log, 'nodesOf g1 after update', () => repository.nodesOf('g1'));
  await step(steps, log, 'deleteEdge e2', () => repository.deleteEdge('e2'));
  await step(steps, log, 'deleteNode n2', () => repository.deleteNode('n2'));
  await step(steps, log, 'nodesOf g1 after deletes', () => repository.nodesOf('g1'));
  await step(steps, log, 'edgesOf g1 after deletes', () => repository.edgesOf('g1'));
  // Check 7: open again over the same database, as a restarted store does.
  await step(steps, log, 'reopen (define the schema again, with data stored)', () => openStore(), () => 'opened');
  await step(steps, log, 'findGraph g1 after reopen', () => repository.findGraph('g1'));
  await deleteDatabase(name);
  return { steps };
}

async function documentStore(nodeHost, variant) {
  const documents = await import('@typedblite/document-store-infrastructure');
  const name = `${PREFIX}_document_${variant.name}`;
  const schema = variant.schema(documents.readDocumentStoreSchema());
  const openStore = () => nodeHost.openSchemaDatabase({ name, engine }, schema);
  await deleteDatabase(name);
  await createDatabase(name);
  const log = [];
  const steps = [];
  const engine = new ProbeEngine(name, log);
  let database;
  await step(steps, log, 'open (define the schema)', async () => {
    ({ database } = await openStore());
  });
  if (!database) return { steps };
  // No change log on a server: full-text search, compaction and vacuum are not run here (ADR-019 D7).
  const noChangeLog = {
    get changeLog() {
      throw new Error('no change log on a server (ADR-019 D7)');
    },
  };
  const repository = new documents.TypeDBLiteDocumentRepository(database, noChangeLog);
  const d1 = {
    documentId: 'p:adr-1',
    title: 'One "quoted" $title {braces} \\ backslash',
    kind: 'adr',
    path: 'docs/adr-1.md',
    body: '# Heading\n\nA body with "quotes", a backslash \\, $dollars and {braces}.\n',
    facets: [{ name: 'status', value: 'accepted' }],
    tags: ['typedb'],
  };
  const d3 = { ...d1, documentId: 'p:adr-3', path: 'docs/adr-3.md', tags: ['typedb', 'server-adapter'] };
  const d2 = { documentId: 'p:feature-1', title: 'Two', kind: 'feature', path: 'docs/f.md', body: 'plain', facets: [], tags: [] };
  await step(steps, log, 'add d1 (a facet, a tag, awkward text)', () => repository.add(d1));
  await step(steps, log, 'add d3 (two tags)', () => repository.add(d3));
  await step(steps, log, 'add d1 again (a duplicate)', () => repository.add(d1));
  steps.at(-1).detector = { errorName: steps.at(-1).error?.name, isDuplicateDocumentError: steps.at(-1).error?.name === 'DuplicateDocumentError' };
  await step(steps, log, 'add d2 (no facets or tags)', () => repository.add(d2));
  await step(steps, log, 'get d1', () => repository.get(d1.documentId), (value) => ({ ...value, bodyRoundTrips: value?.body === d1.body, titleRoundTrips: value?.title === d1.title }));
  await step(steps, log, 'list', () => repository.list({}));
  await step(steps, log, 'list kind adr', () => repository.list({ kind: 'adr' }));
  await step(steps, log, 'update d1 (changed)', () => repository.update({ ...d1, title: 'One, revised' }));
  await step(steps, log, 'update d1 (unchanged)', () => repository.update({ ...d1, title: 'One, revised' }));
  await step(steps, log, 'search by facet (structural only)', () => repository.search({ facets: [{ name: 'status', value: 'accepted' }] }));
  await step(steps, log, 'search by kind (structural only)', () => repository.search({ kind: 'feature' }));
  await step(steps, log, 'remove d2', () => repository.remove(d2.documentId));
  await step(steps, log, 'get d2 after remove', () => repository.get(d2.documentId), (value) => value ?? 'undefined');
  await step(steps, log, 'reopen (define the schema again, with data stored)', () => openStore(), () => 'opened');
  await step(steps, log, 'get d1 after reopen', () => repository.get(d1.documentId), (value) => ({ documentId: value?.documentId, title: value?.title, revision: value?.revision }));
  await deleteDatabase(name);
  return { steps };
}

async function stores() {
  let nodeHost;
  try {
    nodeHost = await import('@typedblite/node-host');
  } catch (error) {
    return { skipped: `the store libraries are not built: ${error.message}` };
  }
  const asShipped = { name: 'as_shipped', schema: (schema) => schema };
  const out = {
    graphStore: await graphStore(nodeHost, asShipped),
    documentStore: await documentStore(nodeHost, asShipped),
    // The same, with the one change the first run showed the schemas need (`@card(0..)` on repeated attributes).
    graphStoreCarded: await graphStore(nodeHost, { name: 'carded', schema: (schema) => repeatedAttributesCarded(schema, ['node-facet']) }),
    documentStoreCarded: await documentStore(nodeHost, {
      name: 'carded',
      schema: (schema) => repeatedAttributesCarded(schema, ['doc-facet', 'doc-tag']),
    }),
  };
  // The detector as it stands today, against the message the server gave for a duplicate key (check 1 has the rest).
  const duplicate = out.graphStore.steps?.find((s) => s.step.startsWith('createGraph g1 again'));
  const message = duplicate?.statements?.at(-1)?.body?.message;
  if (message) {
    const error = new Error(message);
    out.isUniqueConstraintViolationOnTypeDBMessage = nodeHost.isUniqueConstraintViolation(error, 'graph-id');
  }
  return out;
}

// ── Extra observations the adapter's cells need (D3): value JSON per type, iids, documents ───────────────────────────

async function valueShapes() {
  const db = await scratch(
    'values',
    `define
      attribute s, value string; attribute i, value integer; attribute d, value double; attribute dec, value decimal;
      attribute b, value boolean; attribute dt, value date; attribute dtm, value datetime; attribute dtz, value datetime-tz;
      attribute dur, value duration;
      entity holder, owns s, owns i, owns d @card(0..), owns dec @card(0..), owns b, owns dt, owns dtm @card(0..),
        owns dtz @card(0..), owns dur @card(0..);
      relation pairing, relates left, relates right; holder plays pairing:left, plays pairing:right;`,
  );
  await oneShot(
    db,
    'write',
    `insert $h isa holder, has s "text", has i 9007199254740993, has d 1.5, has dec 12.30dec, has b true,
      has dt 2026-12-13, has dtm 2026-12-13T10:11:12.345, has dtz 2026-12-13T10:11:12 Europe/London, has dur P1Y2M3DT4H5M6S;
     $k isa holder, has s "other";
     $r isa pairing, links (left: $h, right: $k);`,
  );
  // The forms whose text could differ between the engines: whole doubles, zero fractions, offsets and UTC. One insert per
  // value, so a literal the server refuses shows up on its own instead of losing the rest.
  const edgeInserts = {};
  await oneShot(db, 'write', 'insert $e isa holder, has s "edges";');
  for (const [attribute, literal] of [
    ['d', '2.0'], ['d', '1000.0'], ['d', '-0.25'], ['d', '1e3'],
    ['dec', '0.000dec'], ['dec', '-7.0dec'], ['dec', '-7dec'], ['dec', '100dec'],
    ['dtm', '2026-12-13T10:11:12'], ['dtm', '2026-12-13T10:11:12.100'], ['dtm', '2026-12-13T10:11'],
    ['dtz', '2026-12-13T10:11:12.5+01:00'], ['dtz', '2026-12-13T10:11:12Z'], ['dtz', '2026-12-13T10:11:12-05:30'],
    ['dur', 'PT0S'], ['dur', 'P2W'], ['dur', 'PT1.5S'],
  ]) {
    const result = await oneShot(db, 'write', `match $e isa holder, has s "edges"; insert $e has ${attribute} ${literal};`);
    edgeInserts[`${attribute} ${literal}`] = result.status === 200 ? 'ok' : (result.body?.code ?? result.status);
  }
  const out = {};
  const raw = async (query, extra) => (await oneShot(db, 'read', query, extra)).body;
  out.edgeInserts = edgeInserts;
  out.edgeValues = {};
  for (const attribute of ['d', 'dec', 'dtm', 'dtz', 'dur']) {
    const body = await raw(`match $e isa holder, has s "edges", has ${attribute} $v; select $v;`);
    out.edgeValues[attribute] = body?.answers?.map((answer) => answer.data.v.value) ?? body;
  }
  out.attributes = await raw('match $h isa holder, has $a; select $a;');
  out.entityAndRelation = await raw('match $r isa pairing, links (left: $h); select $r, $h;');
  out.withInstanceTypes = await raw('match $h isa holder, has s "text"; select $h;', { queryOptions: { includeInstanceTypes: true } });
  out.withoutInstanceTypes = await raw('match $h isa holder, has s "text"; select $h;', { queryOptions: { includeInstanceTypes: false } });
  out.types = await raw('match $t sub holder; select $t;');
  out.reduce = await raw('match $h isa holder; reduce $c = count;');
  out.valueVariables = await raw('match $h isa holder, has i $i; let $j = $i + 1; select $j;');
  out.fetch = await raw('match $h isa holder, has s "text"; fetch { "s": $h.s, "i": $h.i, "dtz": [$h.dtz], "dec": [$h.dec] };');
  const iid = out.entityAndRelation?.answers?.[0]?.data?.h?.iid;
  out.iidRoundTrip = iid ? await raw(`match $x iid ${iid}; select $x;`) : 'no iid answered';
  out.writeAnswer = summary(await oneShot(db, 'write', 'insert $h isa holder, has s "written";'));
  out.writeAnswerBody = (await oneShot(db, 'write', 'insert $h isa holder, has s "written again";')).body;
  out.deleteAnswerBody = (await oneShot(db, 'write', 'match $h isa holder, has s "written"; delete $h;')).body;
  out.defineAnswerBody = (await oneShot(db, 'schema', 'define attribute later, value string;')).body;
  {
    const response = await fetch(`${URL_BASE}/v1/query`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ databaseName: db, transactionType: 'read', query: 'match $h isa holder, has i $i; select $i;', commit: false }),
    });
    const text = await response.text();
    out.bigIntegerRawText = text.match(/"value":\s*([0-9.e+-]+)/)?.[0] ?? text.slice(0, 300);
  }
  out.serverVersion = (await http('GET', '/v1/version')).body;
  out.health = summary(await http('GET', '/health'));
  out.databaseInfo = (await http('GET', `/v1/databases/${db}`)).body;
  await deleteDatabase(db);
  return out;
}

// ── Run ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const CHECKS = [
  ['1. key violations: code and message', keyViolations],
  ['2. lifting answerCountLimit; a truncated answer', answerLimit],
  ['3. commit: true on /v1/query', oneShotCommit],
  ['4. a commit conflict between two write transactions', commitConflict],
  ['5. a transaction past its timeout', transactionTimeout],
  ['6 and 7. the stores unchanged on a server; the schemas re-defined on reopen', stores],
  ['extra. value, concept and answer shapes (D3)', valueShapes],
];

async function main() {
  const deadline = Date.now() + 180_000;
  while (!(await signIn())) {
    if (Date.now() > deadline) {
      console.error(`TypeDB did not accept a sign-in at ${URL_BASE} within 3 minutes.`);
      process.exit(2);
    }
    await sleep(2000);
  }
  const results = { server: URL_BASE, ranAt: new Date().toISOString(), checks: {} };
  for (const [label, check] of CHECKS) {
    try {
      results.checks[label] = await check();
    } catch (error) {
      results.checks[label] = { probeError: String(error?.stack ?? error) };
    }
    // Every result in the log, one check at a time, so a long run is readable as it goes.
    console.log(`::group::${label}`);
    console.log(JSON.stringify(results.checks[label], null, 2));
    console.log('::endgroup::');
  }
  if (OUT) await writeFile(OUT, `${JSON.stringify(results, null, 2)}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `## TypeDB live-server checks\n\n${Object.keys(results.checks)
        .map((label) => `- ${label}: ${'probeError' in results.checks[label] ? 'the probe failed' : 'recorded'}`)
        .join('\n')}\n\nThe results are in the \`typedb-server-checks\` artifact and in this job's log.\n`,
    );
  }
}

await main();
