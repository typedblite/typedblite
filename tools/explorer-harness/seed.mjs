// Builds the explorer harness's store: `store/explorer.db`, a SQLite file the graph explorer opens with
// "Explorer: Open a Store…" > "A store file…".
//
//   node tools/explorer-harness/seed.mjs [--size small|medium|large] [--out <file>]
//
// small  ≈ 60 nodes   (fits one screen)
// medium ≈ 600 nodes  (default; "browse all tickets" passes the 500-node cap, so the cap message shows)
// large  ≈ 3,000 nodes
//
// The data is deterministic: the same size gives the same store, so a bug you saw can be seen again.
// The script replaces its own output file and nothing else.
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSchemaDatabase } from '@typedblite/node-host';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);

const SIZES = { small: { teams: 3, people: 12, projects: 4, tickets: 30 }, medium: { teams: 8, people: 80, projects: 14, tickets: 480 }, large: { teams: 20, people: 400, projects: 50, tickets: 2400 } };
const size = flag('size', 'medium');
const shape = SIZES[size];
if (!shape) throw new Error(`--size is one of ${Object.keys(SIZES).join(', ')}`);
const out = resolve(flag('out', join(here, 'store', 'explorer.db')));

// A small linear-congruential generator, so the store is the same on every run.
let state = 20261204;
const random = () => ((state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (list) => list[Math.floor(random() * list.length)];
const quote = (text) => JSON.stringify(text);

const FIRST = ['Ada', 'Grace', 'Alan', 'Edsger', 'Barbara', 'Donald', 'Margaret', 'Linus', 'Radia', 'Ken', 'Dennis', 'Hedy', 'Tim', 'Sophie', 'Katherine', 'Claude'];
const LAST = ['Lovelace', 'Hopper', 'Turing', 'Dijkstra', 'Liskov', 'Knuth', 'Hamilton', 'Torvalds', 'Perlman', 'Thompson', 'Ritchie', 'Lamarr', 'Berners-Lee', 'Wilson', 'Johnson', 'Shannon'];
const TITLES = ['Engineer', 'Senior Engineer', 'Staff Engineer', 'Engineering Manager', 'Designer', 'Product Manager'];
const TEAMS = ['Platform', 'Storage', 'Language', 'Editor', 'Docs', 'Sync', 'Quality', 'Release', 'Search', 'Security', 'Mobile', 'Web', 'Data', 'Infra', 'Growth', 'Support', 'Billing', 'Identity', 'Design', 'Research'];
const PROJECTS = ['Atlas', 'Beacon', 'Cobalt', 'Delta', 'Ember', 'Falcon', 'Garnet', 'Harbor', 'Iris', 'Juniper', 'Kestrel', 'Lantern', 'Meridian', 'Nimbus'];
const STATUSES = ['open', 'in-progress', 'in-review', 'done', 'blocked'];
const LABELS = ['bug', 'feature', 'docs', 'perf', 'security', 'tech-debt', 'ux', 'flaky-test'];
const VERBS = ['Fix', 'Add', 'Remove', 'Speed up', 'Document', 'Rework', 'Investigate', 'Cache', 'Migrate', 'Trace'];
const NOUNS = ['the importer', 'login redirect', 'schema diff', 'index scan', 'sync cursor', 'export dialog', 'retry loop', 'config loader', 'graph panel', 'search ranking', 'upload path', 'cold start'];

const schema = readFileSync(join(here, 'schema.typeqlite'), 'utf8');
rmSync(out, { force: true });
rmSync(`${out}-wal`, { force: true });
rmSync(`${out}-shm`, { force: true });
mkdirSync(dirname(out), { recursive: true });

// `openSchemaDatabase` names the file `<name>.db` under `storagePath`.
const name = out.replace(/\.db$/, '').split('/').pop();
const { database } = await openSchemaDatabase({ name, storagePath: dirname(out), ensureDirectory: true }, schema);

const statements = [];
const insert = (statement) => statements.push(statement);
const ids = (prefix, count) => Array.from({ length: count }, (_, index) => `${prefix}-${index + 1}`);

const teams = ids('team', shape.teams);
const people = ids('person', shape.people);
const projects = ids('project', shape.projects);
const tickets = ids('ticket', shape.tickets);

teams.forEach((id, index) => insert(`insert $x isa team, has team-id ${quote(id)}, has team-name ${quote(TEAMS[index % TEAMS.length])};`));
projects.forEach((id, index) => insert(`insert $x isa project, has project-id ${quote(id)}, has project-name ${quote(PROJECTS[index % PROJECTS.length])};`));
LABELS.forEach((label) => insert(`insert $x isa tag, has label-name ${quote(label)};`));
people.forEach((id, index) =>
  insert(`insert $x isa person, has person-id ${quote(id)}, has full-name ${quote(`${FIRST[index % FIRST.length]} ${LAST[Math.floor(index / FIRST.length + index) % LAST.length]}`)}, has title ${quote(pick(TITLES))};`),
);
tickets.forEach((id) =>
  insert(
    `insert $x isa ticket, has ticket-id ${quote(id)}, has ticket-title ${quote(`${pick(VERBS)} ${pick(NOUNS)}`)}, has priority ${1 + Math.floor(random() * 4)}, has status ${quote(pick(STATUSES))}, has estimate-hours ${(1 + Math.floor(random() * 32)) / 2};`,
  ),
);

// A relation is inserted by matching its players. `link-key` is its identity, so a pair is never linked twice.
const seen = new Set();
const relate = (relation, roles, key, ...matchers) => {
  if (seen.has(`${relation}|${key}`)) return;
  seen.add(`${relation}|${key}`);
  const match = matchers.map(([variable, type, keyName, id]) => `$${variable} isa ${type}, has ${keyName} ${quote(id)};`).join(' ');
  const links = roles.map(([role, variable]) => `${role}: $${variable}`).join(', ');
  insert(`match ${match} insert $rel isa ${relation}, links (${links}), has link-key ${quote(`${relation}|${key}`)};`);
};

people.forEach((person, index) => {
  const team = teams[index % teams.length];
  relate('membership', [['member', 'p'], ['team', 't']], `${person}|${team}`, ['p', 'person', 'person-id', person], ['t', 'team', 'team-id', team]);
  if (random() < 0.25) {
    const other = pick(teams);
    relate('membership', [['member', 'p'], ['team', 't']], `${person}|${other}`, ['p', 'person', 'person-id', person], ['t', 'team', 'team-id', other]);
  }
  if (index >= 4 && random() < 0.5) {
    const mentor = people[Math.floor(random() * Math.min(index, 8))];
    relate('mentoring', [['mentor', 'a'], ['mentee', 'b']], `${mentor}|${person}`, ['a', 'person', 'person-id', mentor], ['b', 'person', 'person-id', person]);
  }
});

tickets.forEach((ticket, index) => {
  const project = projects[index % projects.length];
  const team = pick(teams);
  relate('ownership', [['owner', 't'], ['owned', 'p'], ['owned-ticket', 'k']], `${team}|${project}|${ticket}`, ['t', 'team', 'team-id', team], ['p', 'project', 'project-id', project], ['k', 'ticket', 'ticket-id', ticket]);
  const assignee = pick(people);
  relate('assignment', [['assignee', 'p'], ['work', 'k']], `${assignee}|${ticket}`, ['p', 'person', 'person-id', assignee], ['k', 'ticket', 'ticket-id', ticket]);
  const label = pick(LABELS);
  relate('tagging', [['tagged', 'k'], ['tagged-with', 'l']], `${ticket}|${label}`, ['k', 'ticket', 'ticket-id', ticket], ['l', 'tag', 'label-name', label]);
  if (index > 0 && random() < 0.35) {
    const blocker = tickets[Math.floor(random() * index)];
    relate('dependency', [['blocked', 'a'], ['blocker', 'b']], `${ticket}|${blocker}`, ['a', 'ticket', 'ticket-id', ticket], ['b', 'ticket', 'ticket-id', blocker]);
  }
  if (random() < 0.3) {
    const reviewer = pick(people);
    relate('review', [['author', 'a'], ['reviewer', 'r'], ['subject', 'k']], `${assignee}|${reviewer}|${ticket}`, ['a', 'person', 'person-id', assignee], ['r', 'person', 'person-id', reviewer], ['k', 'ticket', 'ticket-id', ticket]);
  }
});

await database.transaction(async (tx) => {
  for (const statement of statements) await tx.execute(statement);
});
await database.close();
console.log(`Wrote ${out}\n  ${size}: ${teams.length} teams, ${people.length} people, ${projects.length} projects, ${tickets.length} tickets, ${LABELS.length} tags, ${seen.size} relations (${statements.length} statements)`);
