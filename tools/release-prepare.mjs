// Prepare the next release from the Conventional Commits since the last one: `node tools/release-prepare.mjs`.
//
// Nx release decides the version (nx.json: `feat` is a minor, `fix` and `perf` a patch, `!` or a `BREAKING CHANGE:` footer a major,
// and `docs`, `test`, `chore`, `ci`, `build`, `refactor` and `style` change nothing that ships, so they release nothing), sets it in
// the packages and the lockfile, and commits `chore(release): v<version>`. This script does the rest of what
// docs/development/releasing.md used to ask a maintainer to do by hand, in a second commit:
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
//   node tools/release-prepare.mjs --draft     print the changelog draft for the commits since the last release, and stop
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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

/** The Conventional Commits since `tag`, oldest first, merge commits and unconventional ones left out. */
export function commitsSince(tag, until = 'HEAD') {
  const log = git('log', '--reverse', '--format=%s%x1f%b%x1e', `${tag}..${until}`);
  return log
    .split('\x1e')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [subject, body] = entry.split('\x1f');
      return parseCommit(subject ?? '', body ?? '');
    })
    .filter((commit) => commit !== undefined);
}

const lastTag = () => git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const write = (path, text) => writeFileSync(resolve(ROOT, path), text);

function main() {
  const draft = process.argv.includes('--draft');
  const tag = lastTag();
  if (draft) {
    console.log(draftChangelog(commitsSince(tag)) || `Nothing user-facing since ${tag}.`);
    return;
  }
  const output = (released) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `released=${released}\n`);

  const before = git('rev-parse', 'HEAD');
  execFileSync('npm', ['exec', 'nx', '--', 'release', 'version'], { cwd: ROOT, stdio: 'inherit' });
  if (git('rev-parse', 'HEAD') === before) {
    console.log(`Nothing to release since ${tag}.`);
    output(false);
    return;
  }

  const version = JSON.parse(read('libs/runtime/package.json')).version;
  const date = new Date().toISOString().slice(0, 10);
  // The commits are read up to the release commit Nx has just made, which holds only version numbers.
  const drafted = draftChangelog(commitsSince(tag, 'HEAD~1'));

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
