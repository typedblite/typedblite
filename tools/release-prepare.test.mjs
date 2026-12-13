// `npm run test-tools`: the pure parts of tools/release-prepare.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { VERSION_STATEMENTS, draftChangelog, parseCommit, promoteUnreleased, withStatedVersion, withVersion } from './release-prepare.mjs';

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
