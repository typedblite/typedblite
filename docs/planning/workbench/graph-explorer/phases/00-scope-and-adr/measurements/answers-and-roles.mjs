// Phase 00 measurement: what the engine host answers that a graph could be built from.
//   node answers-and-roles.mjs   (needs apps/engine-host/dist/sidecar.cjs, i.e. `nx run engine-host:bundle`)
// 1. the shape of a row's cells (thing, attribute), 2. whether a role-type variable returns a role, 3. whether `iid` pins a thing,
// 4. whether the schema is reachable through the host, 5. a limit clause, 6. a fetch.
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
const show = (label, envelope) => console.log(`\n## ${label}\n${JSON.stringify(envelope.status === 'success' ? envelope.data : envelope.error, null, 1).slice(0, 1400)}`);

const schema = `define
  attribute name value string;
  attribute since value integer;
  entity person, owns name, plays employment:employee;
  entity company, owns name, plays employment:employer;
  relation employment, relates employee, relates employer, owns since;`;
const { data: session } = await call('session.open', { location: ':memory:', schema });
const s = session.session ?? session.id ?? session;
await call('session.run', { session: s, statement: 'insert $p isa person, has name "Ada"; $c isa company, has name "Acme"; $e isa employment, links (employee: $p, employer: $c), has since 2020;' });

const rows = await call('session.run', { session: s, statement: 'match $e isa employment, links (employee: $p, employer: $c); select $e, $p, $c;' });
show('1. a relation and its players as rows', rows);
const iid = rows.data?.rows?.[0]?.e;
show('1b. an attribute cell, and iid() as a value in a let', await call('session.run', { session: s, statement: 'match $p isa person, has name $n; let $i = iid($p); select $p, $n, $i;' }));
show('2. a role-type variable: links ($r: $x)', await call('session.run', { session: s, statement: 'match $e isa employment, links ($r: $x); select $e, $r, $x;' }));
const answer = (await call('session.run', { session: s, statement: 'match $p isa person; let $i = iid($p); select $i;' })).data?.rows?.[0];
console.log('\n## 3a. what iid($p) answers', JSON.stringify(answer));
const pinned = answer && Object.values(answer)[0];
show('3b. iid pins a thing', await call('session.run', { session: s, statement: `match $x iid ${pinned}; select $x;` }));
show('5. limit', await call('session.run', { session: s, statement: 'match $x isa person; select $x; limit 1;' }));
show('6. fetch', await call('session.run', { session: s, statement: 'match $p isa person; fetch { "name": $p.name };' }));
const ops = await call('session.get', { session: s });
show('4a. session.get', ops);
show('4b. is there a schema operation? (an unknown operation answers an error naming it)', await call('session.schema', { session: s }));
child.stdin.end();
