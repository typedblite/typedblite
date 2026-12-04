// Phase 00 measurement: the host's schema.get, which is the schema graph's data (feature doc: "schemaSnapshot() is the schema graph already as data").
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
const sidecar = fileURLToPath(new URL('../../../../../../../apps/engine-host/dist/sidecar.cjs', import.meta.url));
const child = spawn(process.execPath, [sidecar], { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
const call = async (operation, input = {}) => { child.stdin.write(`${JSON.stringify({ operation, input })}\n`); return JSON.parse((await lines.next()).value); };
const schema = `define
  attribute name value string;
  attribute since value integer;
  entity person, owns name, plays employment:employee;
  entity company, owns name, plays employment:employer;
  entity startup sub company;
  relation employment, relates employee, relates employer, owns since;`;
const { data: s } = await call('session.open', { location: ':memory:', schema });
const session = s.session ?? s.id ?? s;
console.log(JSON.stringify(await call('schema.get', { session }), null, 1));
child.stdin.end();
