// `npm run test-tools`: the pure parts of tools/release-prepare.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SHIPPED_DIRS,
  VERSION_STATEMENTS,
  bumpOf,
  draftChangelog,
  parseCommit,
  parseLog,
  promoteUnreleased,
  releases,
  ships,
  uncountedDependencies,
  withStatedVersion,
  withVersion,
} from './release-prepare.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

test('a Conventional Commit is its type, scope and description', () => {
  assert.deepEqual(parseCommit('feat(runtime): add sort'), { type: 'feat', scope: 'runtime', description: 'add sort', breaking: false });
  assert.deepEqual(parseCommit('fix: a bug'), { type: 'fix', scope: undefined, description: 'a bug', breaking: false });
});

test('a bang or a BREAKING CHANGE footer makes a commit breaking, whatever its type', () => {
  assert.equal(parseCommit('feat(runtime)!: drop it')?.breaking, true);
  assert.equal(parseCommit('refactor: tidy', 'Details.\n\nBREAKING CHANGE: the export is gone')?.breaking, true);
  assert.equal(parseCommit('refactor: tidy', 'BREAKING-CHANGE: hyphenated')?.breaking, true);
  assert.equal(parseCommit('fix: x', 'it mentions breaking change in passing')?.breaking, false);
});

test('a merge or an unconventional subject is not a commit a release reads', () => {
  assert.equal(parseCommit("Merge pull request #1 from typedblite/x"), undefined);
  assert.equal(parseCommit('Update the readme'), undefined);
  assert.equal(parseCommit('feature: not a type'), undefined);
});

test('the draft lists what a user sees, by section, and marks a breaking change', () => {
  const draft = draftChangelog([
    parseCommit('feat(cli): a flag'),
    parseCommit('fix(runtime): a crash'),
    parseCommit('perf: faster'),
    parseCommit('revert: undo it'),
    parseCommit('refactor(runtime)!: rename an export'),
    parseCommit('docs: words'),
    parseCommit('test: a test'),
    parseCommit('chore: tidy'),
  ]);
  assert.equal(
    draft,
    [
      '### Added\n- **cli**: a flag',
      '### Changed\n- faster\n- undo it\n- **Breaking.** **runtime**: rename an export',
      '### Fixed\n- **runtime**: a crash',
    ].join('\n\n'),
  );
});

test('commits that change nothing a user sees draft nothing', () => {
  assert.equal(draftChangelog([parseCommit('docs: a'), parseCommit('ci: b'), parseCommit('style: c')]), '');
});

const CHANGELOG = ['# Changelog', '', 'Intro.', '', '## [Unreleased]', '', '## [1.0.0] - 2026-12-04', '', 'Old.', ''].join('\n');

test('an empty Unreleased takes the draft, and a new empty one stands above', () => {
  const next = promoteUnreleased(CHANGELOG, '1.1.0', '2026-12-10', '### Added\n- a thing');
  assert.equal(next, ['# Changelog', '', 'Intro.', '', '## [Unreleased]', '', '## [1.1.0] - 2026-12-10', '', '### Added', '- a thing', '', '## [1.0.0] - 2026-12-04', '', 'Old.', ''].join('\n'));
});

test('an Unreleased with entries keeps them, and the draft is not used', () => {
  const written = CHANGELOG.replace('## [Unreleased]\n', '## [Unreleased]\n\n### Fixed\n- by hand\n');
  const next = promoteUnreleased(written, '1.0.1', '2026-12-10', '### Added\n- drafted');
  assert.match(next, /## \[1\.0\.1\] - 2026-12-10\n\n### Fixed\n- by hand\n\n## \[1\.0\.0\]/);
  assert.doesNotMatch(next, /drafted/);
});

test('an empty Unreleased with no draft stays empty', () => {
  const next = promoteUnreleased(CHANGELOG, '1.0.1', '2026-12-10', undefined);
  assert.match(next, /## \[Unreleased\]\n\n## \[1\.0\.1\] - 2026-12-10\n\n## \[1\.0\.0\]/);
});

test('a changelog with no Unreleased is refused', () => {
  assert.throws(() => promoteUnreleased('# Changelog\n', '1.0.1', '2026-12-10'), /no "## \[Unreleased\]"/);
});

test('a manifest takes the version and keeps its formatting', () => {
  const text = '{\n  "name": "x",\n  "version": "1.0.0",\n  "license": "MPL-2.0"\n}\n';
  assert.equal(withVersion(text, '1.1.0'), '{\n  "name": "x",\n  "version": "1.1.0",\n  "license": "MPL-2.0"\n}\n');
  assert.equal(withVersion(text, '1.0.0'), text);
});

test('a doc that says which version TypeDBLite is at names the new one, and nothing else changes', () => {
  assert.equal(
    withStatedVersion('The packages are at `1.0.0`. Built with `1.0.0` tools.\nTypeDBLite is at `1.0.0-rc.1`.', '1.1.0'),
    'The packages are at `1.1.0`. Built with `1.0.0` tools.\nTypeDBLite is at `1.1.0`.',
  );
  assert.throws(() => withStatedVersion('No version here.', '1.1.0'), /No "is at/);
});

test('every doc the release updates still says which version it is at', () => {
  for (const doc of VERSION_STATEMENTS) {
    assert.doesNotThrow(() => withStatedVersion(readFileSync(resolve(ROOT, doc), 'utf8'), '9.9.9'), doc);
  }
});

test('a file ships when it is in a published package, a bundled library or the extension, and is not a test or a doc', () => {
  for (const file of [
    'libs/runtime/src/interpreter.ts',
    'libs/runtime/package.json',
    'libs/language/src/generated/ast.ts',
    'apps/cli/src/main.ts',
    'apps/data-store/src/main.ts',
    'libs/explorer/src/graph.ts',
    'apps/vscode/src/extension.ts',
    'apps/vscode/.vscodeignore',
    'apps/vscode/theme-bridge/package.json',
  ]) {
    assert.equal(ships(file), true, file);
  }
  for (const file of [
    'apps/playground/src/main.ts',
    'apps/website/src/pages/playground.astro',
    'tools/dev-typedb.mjs',
    'package-lock.json',
    'AGENTS.md',
    'libs/acceptance/features/x.feature',
    'libs/runtime-wasm/src/lib.rs',
    'libs/runtime/test/sort.test.ts',
    'libs/runtime/src/sort.test.ts',
    'libs/doc-ingest/domain/src/purity.spec.ts',
    'libs/runtime/bench/load.ts',
    'libs/session/test-browser/session.test.ts',
    'libs/typedb-server/server-test/live.ts',
    'apps/vscode/e2e/suite.ts',
    'apps/vscode/smoke/notebook.spec.ts',
    'libs/typedb-server/README.md',
    'apps/vscode/CHANGELOG.md',
    'libs/runtime/project.json',
    'libs/runtime/vitest.config.ts',
    'libs/runtime/vitest.oracle.config.ts',
    'libs/runtime/tsconfig.spec.json',
    'apps/vscode/playwright.config.ts',
    'apps/vscode/esbuild.e2e.mjs',
  ]) {
    assert.equal(ships(file), false, file);
  }
});

test('a folder whose name starts like a shipped one does not ship', () => {
  assert.equal(ships('libs/runtime-wasm/src/lib.rs'), false);
  assert.equal(ships('apps/vscode-extra/src/x.ts'), false);
});

const commit = (subject, files, body = '') => ({ ...parseCommit(subject, body), files });

test('a commit counts only when its type releases and it changes a file that ships', () => {
  assert.equal(releases(commit('feat(runtime): sort', ['libs/runtime/src/sort.ts'])), true);
  assert.equal(releases(commit('feat(playground): run on TypeDB', ['apps/playground/src/main.ts', 'package-lock.json', 'AGENTS.md'])), false);
  assert.equal(releases(commit('feat(tools): a flag', ['tools/dev-typedb.mjs', 'libs/typedb-server/README.md'])), false);
  assert.equal(releases(commit('chore(runtime): tidy', ['libs/runtime/src/sort.ts'])), false);
  assert.equal(releases(commit('test(runtime)!: drop a helper', ['libs/runtime/test/helper.ts'])), false);
});

test('the bump is the biggest a counted commit asks for, and nothing when none counts', () => {
  const site = commit('feat(website): a page', ['apps/website/src/pages/x.astro', 'package-lock.json']);
  const runtimeFix = commit('fix(runtime): a crash', ['libs/runtime/src/x.ts']);
  const cliFeat = commit('feat(cli): a flag', ['apps/cli/src/main.ts']);
  const breaking = commit('refactor(session): rename', ['libs/session/src/x.ts'], 'BREAKING CHANGE: renamed');
  assert.equal(bumpOf([]), undefined);
  assert.equal(bumpOf([site]), undefined);
  assert.equal(bumpOf([site, runtimeFix]), 'patch');
  assert.equal(bumpOf([runtimeFix, cliFeat]), 'minor');
  assert.equal(bumpOf([runtimeFix, cliFeat, breaking]), 'major');
  assert.equal(bumpOf([commit('perf(runtime): faster', ['libs/runtime/src/x.ts'])]), 'patch');
  assert.equal(bumpOf([commit('revert: undo', ['libs/runtime/src/x.ts'])]), 'patch');
});

test('git log with file names reads as commits with their files, unconventional ones left out', () => {
  const log = [
    '\x1efeat(runtime): sort\x1fWhy.\n\nBREAKING CHANGE: gone\x1f\n\nlibs/runtime/src/sort.ts\nlibs/runtime/test/sort.test.ts\n',
    '\x1eUpdate the readme\x1f\x1f\n\nREADME.md\n',
    '\x1efix: no files\x1f\x1f\n',
  ].join('');
  assert.deepEqual(parseLog(log), [
    { type: 'feat', scope: 'runtime', description: 'sort', breaking: true, files: ['libs/runtime/src/sort.ts', 'libs/runtime/test/sort.test.ts'] },
    { type: 'fix', scope: undefined, description: 'no files', breaking: false, files: [] },
  ]);
});

test('a project a shipped one depends on is reported when its folder is not counted', () => {
  const node = (root) => ({ data: { root } });
  const graph = {
    nodes: { runtime: node('libs/runtime'), helper: node('libs/helper'), vscode: node('apps/vscode'), explorer: node('libs/explorer'), site: node('apps/website') },
    dependencies: {
      vscode: [{ target: 'explorer' }, { target: 'npm:langium' }],
      explorer: [{ target: 'runtime' }],
      runtime: [{ target: 'helper' }],
      site: [{ target: 'runtime' }],
    },
  };
  assert.deepEqual(uncountedDependencies(graph, ['vscode']), ['helper']);
  assert.deepEqual(uncountedDependencies(graph, ['vscode'], [...SHIPPED_DIRS, 'libs/helper']), []);
});
