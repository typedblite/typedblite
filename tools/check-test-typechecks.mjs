// A project's tests are type-checked before they run: `npm run typecheck` (and so the gate and CI).
//
// Vitest strips types and runs, so a spec with a type error passes `nx test` and fails only later, where the specs are type-checked
// (this happened to `libs/explorer/test/host.test.ts`: green locally, red in the gate). Nx runs `typecheck` first when the `test`
// target lists it in `dependsOn`, so a local `nx test <project>` then stops on the same error the gate would. This reads every
// `project.json` and fails naming each project that has a `test` and a `typecheck` target and does not list it.
//
// A project with a `test` target and no `typecheck` target is named in EXEMPT with the reason, so skipping the check is a decision
// someone wrote down and not an accident.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** Projects with a `test` target and no `typecheck` target, and why. */
export const EXEMPT = {
  'typedblite-runtime': 'its specs are compiled by no `typecheck` target; adding one is its own change, with its own findings',
};

/** Every `project.json` under `libs` and `apps`, parsed, with its path. */
export function projects(root = ROOT) {
  const found = [];
  const walk = (dir, depth) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const path = join(dir, entry.name);
      if (existsSync(join(path, 'project.json'))) found.push({ path: join(path, 'project.json'), project: JSON.parse(readFileSync(join(path, 'project.json'), 'utf8')) });
      if (depth < 3) walk(path, depth + 1);
    }
  };
  for (const top of ['libs', 'apps']) if (existsSync(join(root, top))) walk(join(root, top), 0);
  return found;
}

/** The problems, as sentences: empty when every project type-checks its tests before it runs them. */
export function problems(all = projects()) {
  const out = [];
  for (const { path, project } of all) {
    const targets = project.targets ?? {};
    if (targets.test === undefined) continue;
    if (targets.typecheck === undefined) {
      if (EXEMPT[project.name] === undefined) out.push(`${project.name} (${path}): has a test target and no typecheck target, and is not in EXEMPT`);
      continue;
    }
    if (EXEMPT[project.name] !== undefined) out.push(`${project.name}: is in EXEMPT but has a typecheck target now; remove it from EXEMPT`);
    if (!(targets.test.dependsOn ?? []).includes('typecheck')) out.push(`${project.name} (${path}): test does not depend on typecheck`);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = problems();
  if (found.length > 0) {
    console.error(`Tests must be type-checked before they run (tools/check-test-typechecks.mjs):\n${found.map((line) => `  - ${line}`).join('\n')}\nAdd "typecheck" to the test target's dependsOn.`);
    process.exit(1);
  }
  console.log('Every project type-checks its tests before it runs them.');
}
