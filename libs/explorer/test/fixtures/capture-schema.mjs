// Captures a real `schema.get` answer from the built engine host into schema.json, so the specs read what the host really sends.
//   node capture-schema.mjs   (needs apps/engine-host/dist/sidecar.cjs)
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
// `employee` is a subtype of `person` and owns only `nick` itself: its `name` is inherited, and the snapshot must not list it.
const schema = `define
  attribute name value string;
  attribute nick sub name;
  attribute since value integer;
  entity person @abstract, owns name @key, plays employment:employee;
  entity employee sub person, owns nick;
  entity company, owns name, plays employment:employer;
  relation employment, relates employee, relates employer, owns since;`;
const { data: opened } = await call('session.open', { location: ':memory:', schema });
const { data } = await call('schema.get', { session: opened.id });
const { data: empty } = await call('schema.get', { session: (await call('session.open', { location: ':memory:' })).data.id });
writeFileSync(fileURLToPath(new URL('./schema.json', import.meta.url)), `${JSON.stringify({ schema, snapshot: data, empty }, null, 2)}\n`);
console.log(Object.keys(data).map((k) => `${k}: ${data[k].length}`).join('\n'));
child.stdin.end();
