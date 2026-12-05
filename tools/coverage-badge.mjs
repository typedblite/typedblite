// The coverage badge's data: `npm run coverage-badge`, after `CI=true npm test` has written `coverage/<project>/lcov.info`.
//
// It adds up the lines every project's unit run covered and writes `docs/badges/coverage.json`, in the shape shields.io's
// endpoint badge reads (https://shields.io/badges/endpoint-badge). The README and the website's landing page point their
// badge at that file on `main`, so the number a visitor sees is the one in the repository, not a third party's copy of it.
//
// It is a line total over every project, counted the way each project's own 80% floor counts lines, with the files the
// projects exclude by name left out (they are not in the lcov). Run it and commit the file when coverage has moved.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** Lines found and hit in one lcov report. */
export function linesOf(lcov) {
  let found = 0;
  let hit = 0;
  for (const line of lcov.split('\n')) {
    if (line.startsWith('LF:')) found += Number(line.slice(3));
    else if (line.startsWith('LH:')) hit += Number(line.slice(3));
  }
  return { found, hit };
}

/** The shields endpoint document for a line total. */
export function badgeOf({ found, hit }) {
  if (found === 0) throw new Error('No lines were found: run `CI=true npm test` first.');
  const percent = (100 * hit) / found;
  const color = percent >= 90 ? 'brightgreen' : percent >= 80 ? 'green' : percent >= 70 ? 'yellow' : 'red';
  return { schemaVersion: 1, label: 'coverage', message: `${Math.floor(percent)}%`, color };
}

/** Every project's lcov report under `coverage/`, added up. */
export function totalOf(root = ROOT) {
  const dir = join(root, 'coverage');
  if (!existsSync(dir)) throw new Error('There is no coverage/ directory: run `CI=true npm test` first.');
  const total = { found: 0, hit: 0 };
  for (const project of readdirSync(dir)) {
    const report = join(dir, project, 'lcov.info');
    if (!existsSync(report)) continue;
    const { found, hit } = linesOf(readFileSync(report, 'utf8'));
    total.found += found;
    total.hit += hit;
  }
  return total;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const total = totalOf();
  const badge = badgeOf(total);
  writeFileSync(join(ROOT, 'docs/badges/coverage.json'), `${JSON.stringify(badge, null, 2)}\n`);
  console.log(`coverage ${badge.message}: ${total.hit} of ${total.found} lines, over ${readdirSync(join(ROOT, 'coverage')).length} projects.`);
}
