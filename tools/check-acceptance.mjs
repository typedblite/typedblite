// Every command and query of a store has a Cucumber feature and a Screenplay action: `npm run check-acceptance`.
//
// The rule is "every Domain Command and Query ships with a feature" (libs/acceptance/README.md). A rule that is only written down
// is forgotten the first time someone is in a hurry, so this reads each application library's messages file, finds every
// `export class <Name>Command` and `<Name>Query`, and fails naming the ones that have:
//   - no `features/<context>/<name-in-kebab-case>.feature`, with at least one Scenario in it, or
//   - no action in `features/support/<context>.ts` that dispatches it.
// It runs first in the `acceptance:test` target, so the gate and CI both stop on it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const FEATURES = join(ROOT, 'libs/acceptance/features');

/** `AddDocumentCommand` is `add-document`; `ListEdgesQuery` is `list-edges`. */
export const featureName = (className) =>
  className
    .replace(/(Command|Query)$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();

/** Every `{ context, className }` declared in an application library's messages file. */
export function messages(root = ROOT) {
  const found = [];
  for (const group of readdirSync(join(root, 'libs'), { withFileTypes: true })) {
    const lib = join(root, 'libs', group.name, 'application', 'src', 'lib');
    if (!group.isDirectory() || !existsSync(lib)) continue;
    for (const file of readdirSync(lib).filter((name) => /messages\.ts$/.test(name))) {
      for (const match of readFileSync(join(lib, file), 'utf8').matchAll(/export class (\w+(?:Command|Query))\b/g)) {
        found.push({ context: group.name, className: match[1] });
      }
    }
  }
  return found;
}

/** What is missing, as sentences. Empty means every command and query has its feature and its action. */
export function missing(root = ROOT, features = FEATURES) {
  const problems = [];
  for (const { context, className } of messages(root)) {
    const feature = join(features, context, `${featureName(className)}.feature`);
    if (!existsSync(feature)) {
      problems.push(`${className}: no feature at libs/acceptance/features/${context}/${featureName(className)}.feature`);
    } else if (!/^\s*Scenario(?: Outline)?:/m.test(readFileSync(feature, 'utf8'))) {
      problems.push(`${className}: ${featureName(className)}.feature has no Scenario`);
    }
    const support = join(features, 'support', `${context}.ts`);
    if (!existsSync(support) || !new RegExp(`\\b${className}\\b`).test(readFileSync(support, 'utf8'))) {
      problems.push(`${className}: no Screenplay action dispatching it in libs/acceptance/features/support/${context}.ts`);
    }
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = missing();
  const count = messages().length;
  if (problems.length > 0) {
    console.error(`${problems.length} gap(s) in the acceptance features (${count} commands and queries):\n`);
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error('\nEvery command and query needs a feature and an action: see libs/acceptance/README.md.');
    process.exit(1);
  }
  console.log(`Every one of the ${count} commands and queries has a feature and an action.`);
}
