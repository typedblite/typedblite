// Captures real `session.run` answers (structured) from the built engine host into runs.json, so the specs read what the host
// really sends and not a shape written by hand.   node capture.mjs   (needs apps/engine-host/dist/sidecar.cjs)
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const sidecar = fileURLToPath(new URL('../../../../apps/engine-host/dist/sidecar.cjs', import.meta.url));
const child = spawn(process.execPath, [sidecar], { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
const call = async (operation, input = {}) => {
  child.stdin.write(`${JSON.stringify({ operation, input })}\n`);
  return JSON.parse((await lines.next()).value);
};
const schema = `define
  attribute name value string;
  attribute since value integer;
  entity person, owns name, plays employment:employee;
  entity company, owns name, plays employment:employer;
  relation employment, relates employee, relates employer, owns since;`;
const { data: opened } = await call('session.open', { location: ':memory:', schema });
const session = opened.id;
const statements = {
  define: 'define attribute nick value string;',
  write: 'insert $p isa person, has name "Ada"; $c isa company, has name "Acme"; $e isa employment, links (employee: $p, employer: $c), has since 2020;',
  read: 'match $p isa person, has name $n; select $p, $n;',
  relation: 'match $e isa employment, links ($r: $x); select $e, $r, $x;',
  reduce: 'match $p isa person; reduce $c = count;',
  fetch: 'match $p isa person; fetch { "name": $p.name };',
  empty: 'match $p isa person, has name "Nobody"; select $p;',
  refused: 'match $x isa nothing; select $x;',
};
const runs = {};
for (const [name, statement] of Object.entries(statements)) {
  const { data } = await call('session.run', { session, statement, structured: true });
  runs[name] = { statement, result: data };
}
// Many rows, for the row limit.
await call('session.run', { session, statement: `insert ${Array.from({ length: 150 }, (_, i) => `$p${i} isa person, has name "p${i}";`).join(' ')}` });
runs.many = { statement: 'match $p isa person; select $p;', result: (await call('session.run', { session, statement: 'match $p isa person; select $p;', structured: true })).data };
writeFileSync(fileURLToPath(new URL('./runs.json', import.meta.url)), `${JSON.stringify(runs, null, 2)}\n`);
console.log(Object.entries(runs).map(([k, v]) => `${k}: ${v.result.kind}${v.result.rows ? ` ${v.result.rows.length} rows` : ''}`).join('\n'));
child.stdin.end();
