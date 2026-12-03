// Phase 00 measurement: what a 10,000-thing store costs through the host, with and without a limit (invariant 4).
//   node size.mjs   (needs apps/engine-host/dist/sidecar.cjs)
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const sidecar = fileURLToPath(new URL('../../../../../../../apps/engine-host/dist/sidecar.cjs', import.meta.url));
const child = spawn(process.execPath, [sidecar], { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
const call = async (operation, input = {}) => {
  child.stdin.write(`${JSON.stringify({ operation, input })}\n`);
  return JSON.parse((await lines.next()).value);
};
const timed = async (label, statement, session) => {
  const t = performance.now();
  const r = await call('session.run', { session, statement });
  const ms = Math.round(performance.now() - t);
  const bytes = JSON.stringify(r).length;
  console.log(`${label.padEnd(54)} ${String(ms).padStart(6)} ms  ${String(r.data?.rows?.length ?? '-').padStart(6)} rows  ${(bytes / 1024).toFixed(0).padStart(6)} KiB  ${r.data?.kind ?? r.error?.code}`);
};

const schema = `define
  attribute name value string;
  entity person, owns name, plays friendship:friend;
  relation friendship, relates friend;`;
const { data: s } = await call('session.open', { location: ':memory:', schema });
const session = s.session ?? s.id ?? s;
const N = 10_000;
let t = performance.now();
await call('session.begin', { session });
for (let i = 0; i < N; i += 500) {
  const batch = Array.from({ length: Math.min(500, N - i) }, (_, k) => `$p${k} isa person, has name "n${i + k}";`).join(' ');
  await call('session.run', { session, statement: `insert ${batch}` });
}
await call('session.commit', { session });
console.log(`inserted ${N} people in ${Math.round(performance.now() - t)} ms`);
t = performance.now();
for (let i = 0; i < 2000; i += 250) {
  const pairs = Array.from({ length: 250 }, (_, k) => `match $a isa person, has name "n${i + k}"; $b isa person, has name "n${i + k + 1}"; insert $f isa friendship, links (friend: $a, friend: $b);`);
  for (const p of pairs.slice(0, 1)) await call('session.run', { session, statement: p });
}
await timed('match all people, no limit', 'match $p isa person; select $p;', session);
await timed('match all people with their names, no limit', 'match $p isa person, has name $n; select $p, $n;', session);
await timed('match all people, limit 100', 'match $p isa person; select $p; limit 100;', session);
await timed('match all people with names, limit 100', 'match $p isa person, has name $n; select $p, $n; limit 100;', session);
await timed('count (a reduce)', 'match $p isa person; reduce $c = count;', session);
child.stdin.end();
