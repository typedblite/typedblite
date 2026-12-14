#!/usr/bin/env node
// The data store's HTTP API on a TypeDB server in Docker, rebuilt and restarted as you edit: a way to change the stores and
// try the TypeDB server adapter (`libs/typedb-server`) by hand (ADR-019).
//
//   npm run dev:typedb                 start (or reuse) the container, build, serve on :3400, watch the sources
//   npm run dev:typedb -- --fresh      the same, after deleting the dev database, so the stores' schemas are defined anew
//   npm run dev:typedb -- --no-watch   build once and serve, without watching
//   npm run dev:typedb -- --site       also run the website (`astro dev`), whose playground can then run on this TypeDB
//   npm run dev:typedb -- --stop       stop the container (its data is kept in a Docker volume)
//
// It keeps the container `typedblite-dev-typedb` (typedb/typedb:3.10.4, the version the adapter is tested against) and its
// volume between runs; Ctrl+C stops the watchers and the data store and leaves the server running. With TYPEDB_URL set it
// uses that server and does not touch Docker.
//
// Watched: the TypeScript of the adapter, the engine, node-host, the three store contexts and the data store, rebuilt with
// `tsc -b --watch`, and the two store schema files, copied to `out/`. Any change there restarts the data store. A schema
// change that TypeDB refuses on an existing database needs `--fresh`.
//
// With --site it also runs `nx run website:dev-watch` (`website:dev` with --no-watch), given the same server: the playground
// at /playground/ then offers "Run on: TypeDB" beside the browser (apps/playground/src/dev/typedb-dev.ts). It runs each
// program in a database of its own, deleted and made again on every run, never in the data store's.
//
// Settings (environment): TYPEDB_URL, TYPEDB_DATABASE (typedblite_dev), TYPEDB_USERNAME (admin), TYPEDB_PASSWORD
// (password), TYPEDB_PORT (8000, the host port of the container's HTTP API), DATA_STORE_PORT (3400), DATA_STORE_ROOT (the
// project the data store runs in: tmp/dev-typedb, created and marked on first run), TYPEDB_PLAYGROUND_DATABASE
// (typedblite_playground, the playground's with --site).

import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, watch } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const CONTAINER = 'typedblite-dev-typedb';
const VOLUME = 'typedblite-dev-typedb-data';
const IMAGE = 'typedb/typedb:3.10.4';

const FLAGS = new Set(['--fresh', '--no-watch', '--site', '--stop']);
const args = process.argv.slice(2);
const unknown = args.filter((arg) => !FLAGS.has(arg));
if (unknown.length > 0) {
  console.error(`unknown argument(s): ${unknown.join(' ')}\nusage: npm run dev:typedb [-- --fresh | --no-watch | --site | --stop]`);
  process.exit(2);
}
const fresh = args.includes('--fresh');
const watching = !args.includes('--no-watch');
const withSite = args.includes('--site');

const ownServer = !process.env['TYPEDB_URL'];
const typedbPort = process.env['TYPEDB_PORT'] ?? '8000';
const server = {
  url: (process.env['TYPEDB_URL'] ?? `http://localhost:${typedbPort}`).replace(/\/+$/, ''),
  database: process.env['TYPEDB_DATABASE'] ?? 'typedblite_dev',
  username: process.env['TYPEDB_USERNAME'] ?? 'admin',
  password: process.env['TYPEDB_PASSWORD'] ?? 'password',
};
const dataStorePort = process.env['DATA_STORE_PORT'] ?? '3400';
const projectRoot = resolve(ROOT, process.env['DATA_STORE_ROOT'] ?? 'tmp/dev-typedb');
const dataStoreMain = join(ROOT, 'apps/data-store/out/main.js');

/** The libraries whose `tsc -b` output the data store loads on a server, in dependency order. */
const WATCHED_PROJECTS = [
  'libs/runtime/tsconfig.src.json',
  'libs/persistence/domain/tsconfig.src.json',
  'libs/node-host/tsconfig.src.json',
  'libs/typedb-server/tsconfig.src.json',
  'libs/document-store/domain/tsconfig.src.json',
  'libs/document-store/application/tsconfig.src.json',
  'libs/document-store/infrastructure/tsconfig.src.json',
  'libs/graph-store/domain/tsconfig.src.json',
  'libs/graph-store/application/tsconfig.src.json',
  'libs/graph-store/infrastructure/tsconfig.src.json',
  'libs/doc-ingest/domain/tsconfig.src.json',
  'libs/doc-ingest/application/tsconfig.src.json',
  'libs/doc-ingest/infrastructure/tsconfig.src.json',
  'apps/data-store/tsconfig.app.json',
];

/** Files the build copies rather than compiles: `[source, destination]`. */
const SCHEMAS = ['document-store', 'graph-store'].map((store) => [
  join(ROOT, `libs/${store}/infrastructure/src/lib/${store}.schema.typeqlite`),
  join(ROOT, `libs/${store}/infrastructure/out/lib/${store}.schema.typeqlite`),
]);

const log = (message) => console.log(`\x1b[36m[dev:typedb]\x1b[0m ${message}`);

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { cwd: ROOT, encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  return result;
}

function docker(...dockerArgs) {
  return run('docker', dockerArgs);
}

function fail(message) {
  console.error(`\x1b[31m[dev:typedb]\x1b[0m ${message}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------------------------------------------- TypeDB

function containerState() {
  const result = docker('container', 'inspect', '--format', '{{.State.Running}}', CONTAINER);
  if (result.status !== 0) return 'missing';
  return result.stdout.trim() === 'true' ? 'running' : 'stopped';
}

function startContainer() {
  if (run('docker', ['version', '--format', '{{.Server.Version}}']).status !== 0) {
    fail('Docker is not reachable. Start Docker, or set TYPEDB_URL to a TypeDB server of your own.');
  }
  const state = containerState();
  if (state === 'running') {
    log(`TypeDB container ${CONTAINER} is already running`);
    return;
  }
  const result =
    state === 'stopped'
      ? docker('start', CONTAINER)
      : docker(
          'run', '--detach', '--name', CONTAINER,
          '--publish', `${typedbPort}:8000`,
          '--volume', `${VOLUME}:/var/lib/typedb/data`,
          IMAGE,
        );
  if (result.status !== 0) {
    fail(
      `could not start ${CONTAINER}: ${result.stderr.trim()}\n` +
        `If port ${typedbPort} is taken, stop what holds it or set TYPEDB_PORT; if the container is damaged, ` +
        `\`docker rm ${CONTAINER}\` and run again (its data stays in the volume ${VOLUME}).`,
    );
  }
  log(`TypeDB container ${CONTAINER} ${state === 'stopped' ? 'started again' : `created from ${IMAGE}`}`);
}

async function signIn() {
  const response = await fetch(`${server.url}/v1/signin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: server.username, password: server.password }),
  });
  if (!response.ok) throw new Error(`sign-in answered ${response.status}: ${await response.text()}`);
  return /** @type {{ token: string }} */ (await response.json()).token;
}

/** Wait for the server to take a sign-in; returns a token. */
async function waitForServer(timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      return await signIn();
    } catch (error) {
      lastError = error;
      await new Promise((done) => setTimeout(done, 500));
    }
  }
  fail(`TypeDB at ${server.url} did not accept a sign-in within ${timeoutMs / 1000} s: ${lastError?.cause ?? lastError}`);
}

async function deleteDatabase(token) {
  const response = await fetch(`${server.url}/v1/databases/${encodeURIComponent(server.database)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.ok) log(`deleted database ${server.database}; the data store defines it again`);
  else if (response.status === 404) log(`database ${server.database} did not exist`);
  else fail(`could not delete database ${server.database}: ${response.status} ${await response.text()}`);
}

// --------------------------------------------------------------------------------------------------------- the data store

function build() {
  log('building the data store, the stores and the TypeDB server adapter (nx)…');
  const result = run('npm', ['exec', '--', 'nx', 'run-many', '-t', 'build', '-p', 'data-store', 'typedblite-typedb-server'], {
    stdio: 'inherit',
  });
  if (result.status !== 0) fail('the build failed; fix it and run again');
}

function ensureProject() {
  const marker = process.env['DATA_STORE_MARKER_DIR'] ?? '.data';
  if (existsSync(join(projectRoot, marker, 'project.json'))) return;
  mkdirSync(projectRoot, { recursive: true });
  const result = run(process.execPath, [dataStoreMain, 'init', '--project', 'typedblite-dev'], { cwd: projectRoot });
  if (result.status !== 0) fail(`could not mark ${projectRoot} as a data-store project: ${result.stderr || result.stdout}`);
  log(`marked ${projectRoot} as the data-store project`);
}

let dataStore;
let restarting = false;
let stopping = false;

function startDataStore() {
  dataStore = spawn(process.execPath, ['--enable-source-maps', dataStoreMain], {
    cwd: projectRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      DATA_STORE_ENGINE: 'typedb',
      DATA_STORE_ROOT: projectRoot,
      DATA_STORE_PORT: dataStorePort,
      TYPEDB_URL: server.url,
      TYPEDB_DATABASE: server.database,
      TYPEDB_USERNAME: server.username,
      TYPEDB_PASSWORD: server.password,
    },
  });
  const child = dataStore;
  child.on('exit', (code, signal) => {
    if (child !== dataStore || restarting || stopping) return;
    log(
      `the data store stopped (${signal ?? `exit ${code}`})` +
        (watching ? '; it starts again on the next change' : ''),
    );
    if (!watching) shutdown(code ?? 1);
  });
}

function stopDataStore() {
  const child = dataStore;
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((done) => {
    const timer = setTimeout(() => child.kill('SIGKILL'), 5_000);
    child.once('exit', () => {
      clearTimeout(timer);
      done();
    });
    child.kill('SIGTERM');
  });
}

async function restartDataStore(reason) {
  if (stopping) return;
  restarting = true;
  log(`${reason}: restarting the data store`);
  await stopDataStore();
  restarting = false;
  startDataStore();
}

// --------------------------------------------------------------------------------------------------------------- the site

let site;

/**
 * `astro dev`, through nx so the playground and the sync demo are built first. Its TypeDB settings are this server's; the
 * dev server keeps them and the page never sees them (apps/website/src/integrations/typedb-dev.mjs).
 */
function stopSite() {
  if (!site || site.exitCode !== null || site.signalCode !== null) return;
  try {
    if (process.platform === 'win32') site.kill('SIGTERM');
    else process.kill(-site.pid, 'SIGTERM');
  } catch {
    // Already gone.
  }
}

function startSite() {
  const target = watching ? 'website:dev-watch' : 'website:dev';
  log(`starting the website (nx run ${target}); Astro prints its address when it is ready`);
  site = spawn('npm', ['exec', '--', 'nx', 'run', target], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    // Its own process group, so stopping it stops nx and Astro beneath it, not only npm (Ctrl+C reaches this script,
    // which stops the group). On Windows there are no groups; the console's Ctrl+C reaches every process in it.
    detached: process.platform !== 'win32',
    env: {
      ...process.env,
      TYPEDB_URL: server.url,
      TYPEDB_USERNAME: server.username,
      TYPEDB_PASSWORD: server.password,
      TYPEDB_DATABASE: server.database,
    },
  });
  site.on('exit', (code, signal) => {
    if (stopping) return;
    log(`the website stopped (${signal ?? `exit ${code}`}); the data store goes on`);
    site = undefined;
  });
}

// -------------------------------------------------------------------------------------------------------------- watching

const watchers = [];
let compiler;

function watchSources() {
  // `tsc -b --watch` over every project at once: each rebuilds when its own sources or a referenced declaration change.
  compiler = spawn(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '-b', '--watch', '--preserveWatchOutput', ...WATCHED_PROJECTS], {
    cwd: ROOT,
    stdio: 'inherit',
  });

  // Restart once the output has been quiet for a moment, so one rebuild of several libraries is one restart.
  let timer;
  const changed = new Set();
  const schedule = (what) => {
    changed.add(what);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const names = [...changed];
      changed.clear();
      void restartDataStore(names.length === 1 ? `${names[0]} changed` : `${names.length} projects changed`);
    }, 750);
  };

  for (const project of WATCHED_PROJECTS) {
    const outDir = join(ROOT, project, '..', 'out');
    mkdirSync(outDir, { recursive: true });
    const name = project.replace(/\/tsconfig\.\w+\.json$/, '');
    watchers.push(
      watch(outDir, { recursive: true }, (_event, file) => {
        if (file && /\.(js|typeqlite)$/.test(file)) schedule(name);
      }),
    );
  }
  for (const [source, destination] of SCHEMAS) {
    watchers.push(
      watch(source, () => {
        try {
          copyFileSync(source, destination);
        } catch (error) {
          log(`could not copy ${source}: ${error}`);
        }
      }),
    );
  }
}

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const watcher of watchers) watcher.close();
  compiler?.kill('SIGTERM');
  stopSite();
  void stopDataStore().then(() => {
    if (ownServer && containerState() === 'running') log(`TypeDB is still running; \`npm run dev:typedb -- --stop\` stops it`);
    process.exit(code);
  });
}

// ------------------------------------------------------------------------------------------------------------------ main

if (args.includes('--stop')) {
  if (containerState() !== 'running') {
    log(`${CONTAINER} is not running`);
  } else if (docker('stop', CONTAINER).status === 0) {
    log(`stopped ${CONTAINER}; its data is kept in the volume ${VOLUME}`);
  } else {
    fail(`could not stop ${CONTAINER}`);
  }
  process.exit(0);
}

if (ownServer) startContainer();
else log(`using the TypeDB server at ${server.url}`);
const token = await waitForServer();
log(`TypeDB is up at ${server.url} (${server.username})`);
if (fresh) await deleteDatabase(token);

build();
ensureProject();
startDataStore();
if (watching) watchSources();
if (withSite) startSite();

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

log(
  [
    'ready:',
    `  data store API   http://localhost:${dataStorePort}/api/data-store/help`,
    `  TypeDB HTTP API  ${server.url}  (database ${server.database}, user ${server.username})`,
    `  TypeDB Studio    https://studio.typedb.com  → connect to ${server.url}`,
    `  project          ${projectRoot}`,
    withSite ? '  website          http://localhost:4321/playground/  (or the port Astro prints, if 4321 is taken)' : '',
    withSite ? `                   "Run on" offers TypeDB; each run uses ${process.env['TYPEDB_PLAYGROUND_DATABASE'] ?? 'typedblite_playground'}, made again every time` : '',
    watching ? '  watching the adapter, the stores and the data store; edits restart the server. Ctrl+C to stop.' : '',
  ]
    .filter(Boolean)
    .join('\n'),
);
