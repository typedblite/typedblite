// Prepare the next release from the Conventional Commits since the last one: `node tools/release-prepare.mjs`.
//
// The version comes from the commits that change something a user gets, and only from those. A commit counts when its type releases
// (`feat` a minor; `fix`, `perf` and `revert` a patch; `!` or a `BREAKING CHANGE:` footer a major) AND it changes a file that ships:
// one in a published package, a library the extension bundles, or the extension (`SHIPPED_DIRS`), but not its tests, smoke tests,
// benchmarks, Markdown or test configuration (`ships`). So a pull request that changes only the website, the playground or the
// tools releases nothing, whatever its type, and is not in the changelog draft.
//
// 🔴 The script decides the bump and passes it to `nx release version <bump>`, instead of letting Nx read the commits. Nx counts a
// commit by `nx affected`, which marks every project for any change to package-lock.json (one line for the playground did it, and
// opened a 1.2.0 with no change to any package), and a README as a change to its package.
//
// `nx release version` then sets the version in the packages and the lockfile and commits `chore(release): v<version>`. This script
// does the rest of what docs/development/releasing.md used to ask a maintainer to do by hand, in a second commit:
//   - the two VS Code extensions' manifests take the same version (a manifest test and `check-packages` hold them to it);
//   - `## [Unreleased]` in each changelog becomes `## [<version>] - <date>`, with a new empty one above it. The root changelog is
//     written by hand (Keep a Changelog), so an `[Unreleased]` that has entries is kept as it is; an empty one is drafted from
//     the commits, for the release pull request to be edited. The extensions' changelogs say they follow the bundle when empty;
//   - the docs that say which version TypeDBLite is at (the five-minute tour, which a test holds to the minor, and the
//     compatibility guide) name the new one;
//   - the lockfile follows.
// It never tags and never publishes: the release pull request is merged by a maintainer, `release-tag.yml` tags it, and
// `release.yml` waits for approval in the `npm` environment.
//
//   node tools/release-prepare.mjs             run it: the exit is 0 either way, and `released=true|false` goes to $GITHUB_OUTPUT
//   node tools/release-prepare.mjs --draft     print the bump, the changelog draft and the commits left out since the last
//                                              release, and stop
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { LOCKSTEP_PRIVATE, PUBLISHABLE } from './publishable.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const TYPES = 'feat|fix|perf|revert|refactor|docs|test|build|ci|chore|style';
const SUBJECT = new RegExp(`^(${TYPES})(?:\\(([^()]+)\\))?(!)?: (.+)$`);

/** A commit's subject and body as a release sees it, or `undefined` for one that is not a Conventional Commit (a merge, say). */
export function parseCommit(subject, body = '') {
  const match = SUBJECT.exec(subject.trim());
  if (match === null) return undefined;
  const [, type, scope, bang, description] = match;
  const breaking = bang === '!' || /^BREAKING[ -]CHANGE: /m.test(body);
  return { type, scope, description, breaking };
}

/** The extension's Nx project and folder; the Theme Bridge is inside it. */
export const EXTENSION = { project: 'typeqlite-vscode', dir: 'apps/vscode' };

/** The folders whose files reach a user: the npm packages, the libraries the extension bundles, and the extension. */
export const SHIPPED_DIRS = [...PUBLISHABLE, ...LOCKSTEP_PRIVATE, EXTENSION].map((entry) => entry.dir);

/** Folders inside a shipped one that never ship. */
const NOT_SHIPPED_DIRS = new Set(['test', 'test-browser', 'server-test', 'e2e', 'smoke', 'bench']);
/** Files inside a shipped folder that never ship, or that change nothing a user runs (a README waits for the next release). */
const NOT_SHIPPED_FILE =
  /(?:^|\/)(?:[^/]+\.md|project\.json|tsconfig\.spec\.json|\.gitignore|[^/]+\.(?:test|spec)\.[cm]?[jt]sx?|vitest(?:\.[a-z]+)?\.config\.[cm]?[jt]s|playwright\.config\.[cm]?[jt]s|esbuild\.e2e\.mjs)$/;

/** Whether a file, by its path from the repository root, reaches a user of a package or the extension. */
export function ships(file) {
  const dir = SHIPPED_DIRS.filter((shipped) => file.startsWith(`${shipped}/`)).sort((a, b) => b.length - a.length)[0];
  if (dir === undefined) return false;
  const rest = file.slice(dir.length + 1);
  if (rest.split('/').slice(0, -1).some((part) => NOT_SHIPPED_DIRS.has(part))) return false;
  return !NOT_SHIPPED_FILE.test(rest);
}

/** The bump a commit asks for by its type alone, or `undefined` for a type that releases nothing. */
const bumpOfType = (commit) => {
  if (commit.breaking) return 'major';
  if (commit.type === 'feat') return 'minor';
  if (commit.type === 'fix' || commit.type === 'perf' || commit.type === 'revert') return 'patch';
  return undefined;
};

/** Whether a commit counts toward a release: its type releases something and it changes a file that ships. */
export const releases = (commit) => bumpOfType(commit) !== undefined && commit.files.some(ships);

/** The biggest bump the commits that count ask for (`major`, `minor` or `patch`), or `undefined` when none counts. */
export function bumpOf(commits) {
  const bumps = new Set(commits.filter(releases).map(bumpOfType));
  return ['major', 'minor', 'patch'].find((bump) => bumps.has(bump));
}

/**
 * The projects a shipped project depends on, in the Nx project graph (`nx graph --file`), whose folder is not in `SHIPPED_DIRS`:
 * a change to one would reach users and not count. Empty when the list is complete.
 */
export function uncountedDependencies(graph, shippedProjects, shippedDirs = SHIPPED_DIRS) {
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name) || graph.nodes[name] === undefined) return;
    seen.add(name);
    for (const dependency of graph.dependencies[name] ?? []) visit(dependency.target);
  };
  for (const name of shippedProjects) visit(name);
  const covered = (root) => shippedDirs.some((dir) => root === dir || root.startsWith(`${dir}/`));
  return [...seen].filter((name) => !covered(graph.nodes[name].data.root)).sort();
}

/** The changelog section a commit belongs in, or `undefined` for one that changes nothing a user sees. */
const sectionOf = (commit) => {
  if (commit.breaking) return 'Changed';
  if (commit.type === 'feat') return 'Added';
  if (commit.type === 'fix') return 'Fixed';
  if (commit.type === 'perf' || commit.type === 'revert') return 'Changed';
  return undefined;
};

/** A draft `Added`, `Changed` and `Fixed` list for commits, a breaking one marked **Breaking**. Empty when nothing is user-facing. */
export function draftChangelog(commits) {
  const sections = new Map([['Added', []], ['Changed', []], ['Fixed', []]]);
  for (const commit of commits) {
    const section = sectionOf(commit);
    if (section === undefined) continue;
    const where = commit.scope === undefined ? '' : `**${commit.scope}**: `;
    const text = `${commit.breaking ? '**Breaking.** ' : ''}${where}${commit.description}`;
    sections.get(section).push(`- ${text}`);
  }
  return [...sections]
    .filter(([, lines]) => lines.length > 0)
    .map(([title, lines]) => `### ${title}\n${lines.join('\n')}`)
    .join('\n\n');
}

/**
 * `## [Unreleased]` renamed to the version and date, with a new empty one above it. An `[Unreleased]` with no entries takes
 * `whenEmpty` as its body (a draft, or a sentence), or stays empty when that is `undefined`.
 */
export function promoteUnreleased(changelog, version, date, whenEmpty) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith('## [Unreleased]'));
  if (start === -1) throw new Error('The changelog has no "## [Unreleased]" section.');
  const end = lines.findIndex((line, index) => index > start && /^## \[/.test(line));
  const stop = end === -1 ? lines.length : end;
  const body = lines.slice(start + 1, stop).join('\n').trim();
  const kept = body === '' && whenEmpty !== undefined ? whenEmpty : body;
  const next = [...lines.slice(0, start), '## [Unreleased]', '', `## [${version}] - ${date}`, ''];
  if (kept !== '') next.push(...kept.split('\n'), '');
  next.push(...lines.slice(stop));
  return next.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n*$/, '\n');
}

/** A package.json's text with its `version` set, nothing else about its formatting touched. */
export function withVersion(text, version) {
  const replaced = text.replace(/^(\s*"version":\s*)"[^"]*"/m, `$1"${version}"`);
  if (replaced === text && !text.includes(`"version": "${version}"`)) throw new Error('No "version" to set.');
  return replaced;
}

/** The docs that say which version TypeDBLite is at, as "is at `x.y.z`" or "are at `x.y.z`". */
export const VERSION_STATEMENTS = ['docs/guides/five-minute-tour.tql.md', 'docs/guides/compatibility.md'];

/** A doc's text with the version it says TypeDBLite is at set, nothing else touched. */
export function withStatedVersion(text, version) {
  const pattern = /(\b(?:is|are) at `)\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(`)/g;
  if (!pattern.test(text)) throw new Error('No "is at `x.y.z`" or "are at `x.y.z`" to set.');
  return text.replace(pattern, `$1${version}$2`);
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

/** The format `parseLog` reads: each commit starts with a record separator, then its subject and body, then the files it changed. */
const LOG_FORMAT = '%x1e%s%x1f%b%x1f';

/** `git log --name-only --format=LOG_FORMAT` as Conventional Commits with the files each changed, unconventional ones left out. */
export function parseLog(log) {
  return log
    .split('\x1e')
    .filter((entry) => entry.trim() !== '')
    .map((entry) => {
      const [subject = '', body = '', names = ''] = entry.split('\x1f');
      const commit = parseCommit(subject, body);
      return commit && { ...commit, files: names.split('\n').map((name) => name.trim()).filter(Boolean) };
    })
    .filter((commit) => commit !== undefined);
}

/** The Conventional Commits since `tag`, oldest first, each with the files it changed; merge commits and unconventional ones left out. */
export const commitsSince = (tag, until = 'HEAD') =>
  parseLog(git('log', '--reverse', '--no-merges', '--name-only', `--format=${LOG_FORMAT}`, `${tag}..${until}`));

/** Fails when a project bundled into a package or the extension is in a folder `SHIPPED_DIRS` leaves out. */
function checkShippedDirs() {
  const scratch = mkdtempSync(join(tmpdir(), 'release-prepare-'));
  try {
    const file = join(scratch, 'graph.json');
    execFileSync('npm', ['exec', 'nx', '--', 'graph', `--file=${file}`], { cwd: ROOT, stdio: 'ignore' });
    const { graph } = JSON.parse(readFileSync(file, 'utf8'));
    const shippedProjects = [...PUBLISHABLE, ...LOCKSTEP_PRIVATE, EXTENSION].map((entry) => entry.project);
    const missing = uncountedDependencies(graph, shippedProjects);
    if (missing.length > 0) {
      throw new Error(
        `A package or the extension depends on ${missing.join(', ')}, whose changes would not count toward a release. ` +
          'Add its folder to SHIPPED_DIRS in tools/release-prepare.mjs (or to tools/publishable.mjs).',
      );
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

const lastTag = () => git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const write = (path, text) => writeFileSync(resolve(ROOT, path), text);

function main() {
  const tag = lastTag();
  const commits = commitsSince(tag);
  const counted = commits.filter(releases);
  const bump = bumpOf(commits);

  if (process.argv.includes('--draft')) {
    console.log(bump === undefined ? `Nothing to release since ${tag}.` : `A ${bump} release since ${tag}.\n\n${draftChangelog(counted)}`);
    const leftOut = commits.filter((commit) => bumpOfType(commit) !== undefined && !releases(commit));
    if (leftOut.length > 0) {
      console.log('\nLeft out, because they change no file that ships:');
      for (const commit of leftOut) console.log(`- ${commit.type}${commit.scope ? `(${commit.scope})` : ''}: ${commit.description}`);
    }
    return;
  }
  const output = (released) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `released=${released}\n`);

  checkShippedDirs();
  if (bump === undefined) {
    console.log(`Nothing to release since ${tag}: no commit that releases changes a file that ships.`);
    output(false);
    return;
  }

  const before = git('rev-parse', 'HEAD');
  execFileSync('npm', ['exec', 'nx', '--', 'release', 'version', bump], { cwd: ROOT, stdio: 'inherit' });
  if (git('rev-parse', 'HEAD') === before) throw new Error(`nx release version ${bump} made no release commit.`);

  const version = JSON.parse(read('libs/runtime/package.json')).version;
  const date = new Date().toISOString().slice(0, 10);
  const drafted = draftChangelog(counted);

  for (const manifest of ['apps/vscode/package.json', 'apps/vscode/theme-bridge/package.json']) {
    write(manifest, withVersion(read(manifest), version));
  }
  write('CHANGELOG.md', promoteUnreleased(read('CHANGELOG.md'), version, date, drafted === '' ? undefined : drafted));
  write('apps/vscode/CHANGELOG.md', promoteUnreleased(read('apps/vscode/CHANGELOG.md'), version, date, 'No change to the extension: its version follows the TypeDBLite bundle\'s.'));
  write('apps/vscode/theme-bridge/CHANGELOG.md', promoteUnreleased(read('apps/vscode/theme-bridge/CHANGELOG.md'), version, date, 'No change to the Theme Bridge: its version follows the TypeDBLite bundle\'s.'));
  for (const doc of VERSION_STATEMENTS) write(doc, withStatedVersion(read(doc), version));
  execFileSync('npm', ['install', '--package-lock-only'], { cwd: ROOT, stdio: 'inherit' });

  git('add', 'apps/vscode/package.json', 'apps/vscode/theme-bridge/package.json', 'CHANGELOG.md', 'apps/vscode/CHANGELOG.md', 'apps/vscode/theme-bridge/CHANGELOG.md', ...VERSION_STATEMENTS, 'package-lock.json');
  git('commit', '--signoff', '-m', `chore(release): set the extensions, the changelogs, the docs and the lockfile to ${version}`);
  console.log(`Prepared ${version}.`);
  output(true);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
