---
kind: note
---

# Releasing

How the npm packages are versioned, checked and published. The promises a version makes to users are in
[Versions and compatibility](../guides/compatibility.md). This page is how a maintainer keeps them.

> **Status: `0.3.4` is on npm** (2026-11-29), all six packages, published by the release workflow with provenance and
> by trusted publishing (OIDC). `0.3.3` was the first stable release. See
> [What has been checked](#what-has-been-checked).

## What is released, and with what

| Artifact | Where | Version |
| --- | --- | --- |
| `@typedblite/content-revision`, `@typedblite/language`, `@typedblite/runtime`, `@typedblite/session`, `@typedblite/node-host` | npm | One version for all six, released together |
| `typedblite` (the CLI, `apps/cli`) | npm | The same version |
| The TypeDBLite VS Code extension (`typedblite-workbench`), and the TypeQLite Theme Bridge (`typeqlite-theme`) | VS Code Marketplace and Open VSX | The same version: [below](#the-vs-code-extensions) |
| `@typedblite/explorer`, `@typedblite/debugger`, `@typedblite/notebook` | Not published | `private: true`, at the same version, bumped with the rest |
| `typedblite-conformance`, the playground, the sync demo | Not published | `private: true`, their own version |

The list of published packages is [`tools/publishable.mjs`](../../tools/publishable.mjs), with `LOCKSTEP_PRIVATE` beside it: the private
libraries that take the bundle's version. `release.projects` in `nx.json` must name both lists, and `npm run check-packages` fails if it
doesn't, or if a lockstep library is not `private: true` or not at the bundle's version. `nx release publish` skips them as private.

**The tool is Nx release** (`nx release`), not Changesets. The workspace already runs on Nx, so it adds no
dependency. It versions the six packages as one fixed group, rewrites their dependencies on each other,
updates the lockfile, and publishes in dependency order. Its config is the `release` block in `nx.json`.
The changelog stays hand-written ([CHANGELOG.md](../../CHANGELOG.md), Keep a Changelog), so Nx's changelog
generation is off.

## The checks a package must pass

All three run in `npm run gate` (the clean room only in the full gate, not `--quick`), in CI, and in the
release workflow:

- **`npm run check-api`** ([`tools/check-api.mjs`](../../tools/check-api.mjs)) builds the API reference with
  TypeDoc, every warning an error, and fails if a public signature mentions a type the package does not export, or if a
  name the API exports, or a member a class or interface declares, has no doc comment.
  `npm run docs:api` writes the reference as HTML to `dist/api`.

- **`npm run check-packages`** ([`tools/check-packages.mjs`](../../tools/check-packages.mjs)) reads
  `npm pack --dry-run`, the exact file list `npm publish` would use, for each package. It fails if: a file
  that `main`, `bin`, `exports` or `imports` names is missing; a test, tsconfig, Vitest config, build-info or
  Nx file would ship; a source map names a file that is not shipped; `README.md` or `LICENSE` is missing, or
  the `LICENSE` differs from the root one; the CLI's `bin` lacks its `#!/usr/bin/env node` line; the license,
  `engines`, `repository`, `bugs` or `homepage` disagree with the repository; a scoped package lacks
  `publishConfig.access: "public"`; the versions differ, or a package depends on another at a version other
  than the one being released; or a private workspace package depends on a published one at anything but
  `"*"`. It also checks `nx.json`: the release projects, and that publishing goes to
  `https://registry.npmjs.org/`.
- **`npm run clean-room`** ([`tools/clean-room.mjs`](../../tools/clean-room.mjs)) packs the six tarballs and
  installs them in an empty directory outside the repository, with their dependencies from the registry, and
  then: runs the CLI through its `bin` link against a file database; runs the runtime on `node:sqlite` with the
  language and content-revision packages; runs it on WASM SQLite in Node; runs a transaction through `node-host`; type-checks the published
  declarations with `tsc` and `skipLibCheck: false`; and bundles the `browser` export condition for a browser,
  failing if it reaches a `node:` module. `-- --keep` leaves the directory for a look.

Each check of both scripts has been seen to fail on a broken package (a missing `files` list, a CLI with no
`#!` line, a declaration naming a type that does not exist, a `node:` import in the browser entry).

## One-time setup

Only the maintainer can do these, once:

1. **Claim the unscoped names on npm:** `typedblite` for the CLI (*done with 0.1.0-rc.1*), and `typeqlite`
   to protect it (*still unclaimed on 2026-11-27*). The `@typedblite` org already covers the five libraries. Require 2FA for every member of
   the org, and add a second owner.
2. **The CLI is publishable:** `apps/cli/package.json` has no `"private": true`. *Done with 0.1.0-rc.1.*
3. **The GitHub environment `npm`** (Settings → Environments) has the maintainer as a required reviewer, so that a
   run waits for approval before anything is published. *Created 2026-11-26.*
4. **The first publish of each package needs a token**, because npm only lets a package that exists have a
   trusted publisher. Create a granular access token with read and write access to **all packages** (the unscoped
   `typedblite` does not exist yet, so a token cannot be limited to it) and to the `@typedblite` org, with
   "bypass two-factor authentication" and a short expiry. Save it as the secret `NPM_TOKEN` of the `npm`
   environment, so only an approved run can read it. *Done for 0.1.0-rc.1.*

   🔴 Without "bypass two-factor authentication", the publish step fails with "This operation requires a one-time
   password". `npm token list --json` shows each token's `bypass_2fa`.


   ```bash
   gh secret set NPM_TOKEN --env npm --repo typedblite/typedblite
   ```

5. **Switch to trusted publishing** (*done with `0.3.4`*). npm allows a trusted publisher only for a package that
   exists. It takes npm 11.15 or later, `npm login` and a two-factor code (a token that bypasses two-factor
   authentication is not accepted):

   Every package that `tools/publishable.mjs` lists needs one, so take the names from there:

   ```bash
   for p in $(node -e "import('./tools/publishable.mjs').then((m) => console.log(m.PUBLISHABLE.map((p) => require('./' + p.dir + '/package.json').name).join(' ')))"); do
     npm trust github "$p" --file release.yml --repo typedblite/typedblite --env npm --allow-publish
   done
   ```

   On npmjs.com, a package's trusted publisher must have **`npm publish` ticked** under its allowed actions
   (`--allow-publish` above). 🔴 Without it the publish step fails with
   `403 Forbidden … OIDC permission denied for this action`, with nothing published, as the first run of `0.3.4` did.
   Once ticked, re-run the failed job on the same tag.

   🔴 npm says a new trusted publisher **expires unless a publish uses it within 2 days**.

   *Done 2026-11-30, now that publishing by it has run:* the `NPM_TOKEN` secret is deleted, the token revoked, and each
   of the six packages requires two-factor authentication and disallows tokens. A new package would need step 4's
   token again, for its first publish only.

   🔴 **1.1.0 published six of its eighteen packages** (2026-12-13). Step 5 had named only those six. The publish
   stopped at `@typedblite/persistence-domain`, which has no trusted publisher, and at `@typedblite/typedb-server`,
   which did not exist yet; with no `NPM_TOKEN` either, npm answered "This command requires you to be logged in",
   and the other ten store, ingest and data-store packages were not tried. The way through is step 4 again (a token,
   then re-run the failed job: Nx skips a version that is already on the registry), then step 5 for every package,
   then the token deleted. A package added later needs the same two steps at its first release.

## Making a release

**The version comes from the commits, and the release is prepared for you.** This section is what the automation does, and
what a maintainer does by hand if it is not running.

- **The rule** is in [`tools/release-prepare.mjs`](../../tools/release-prepare.mjs) and the table in [CONTRIBUTING.md](../../CONTRIBUTING.md#releases):
  `feat` is a minor, `fix`, `perf` and `revert` a patch, a `!` or a `BREAKING CHANGE:` footer a major, and `docs`, `test`,
  `chore`, `ci`, `build`, `refactor` and `style` release nothing. The last release is the latest `v*` tag. Of the commits since it,
  only those that change a file that ships count (`SHIPPED_DIRS` and `ships()`: a published package, a library the extension
  bundles, or the extension, without their tests, Markdown or test configuration), and the biggest change among them decides. A
  pull request that changes only the website, the playground or `tools/` releases nothing. The script passes the bump to
  `nx release version <bump>`: Nx's own reading of the commits would count any `package-lock.json` change against every
  package (that is how a playground change opened an empty 1.2.0). It also stops if a package depends on a project outside
  `SHIPPED_DIRS`, whose changes would otherwise go uncounted. Pull requests are merged with a merge commit, so each of a
  pull request's commits is read as it was written: `pr-title.yml` fails a pull request with a commit that is not a Conventional Commit.
- **[`release-prepare.yml`](../../.github/workflows/release-prepare.yml)** runs on every push to `main`. If the commits release
  anything, it force-pushes `release/next` and opens or updates one pull request, `chore(release): v<version>`, and dispatches CI and
  the PR title check on it. The branch holds what step 1 below describes: `nx release version`, then
  [`tools/release-prepare.mjs`](../../tools/release-prepare.mjs), which sets the extensions' manifests, promotes `## [Unreleased]`
  in the three changelogs, names the new version where the five-minute tour and the compatibility guide say which version
  TypeDBLite is at, and updates the lockfile. An `[Unreleased]` with entries is kept as written; an empty one is drafted from
  the commit subjects (`npm run release:prepare -- --draft` shows the draft). **Read it, and edit the changelog in the pull
  request**: the draft is a list of subjects, not release notes. A branch with a commit that is not the bot's is left alone, so
  that an edit is never overwritten. If the commits stop releasing anything, the pull request is closed.
- **Merge it** (a merge commit). **[`release-tag.yml`](../../.github/workflows/release-tag.yml)** then tags the merge commit
  `v<version>` and `typedblite-v<version>`, and starts `release.yml` and `release-extension.yml` on them.
- **Approve the two runs** in the `npm` and `marketplaces` environments. That is still the last decision (step 4 below).

Nothing in the automation merges, publishes or approves. It needs the setting *Allow GitHub Actions to create and approve pull
requests* (Settings → Actions → General). The two workflows install nothing in a job that can write: the commits are prepared in a
read-only job and handed over as a git bundle. `npm exec nx -- release version --dry-run` prints the version and the files it would
change, and changes nothing.

**By hand**, when you need a version the commits do not give (a release candidate, say) or the automation is off, the steps are these:

**One bundle, one version.** A release is one pull request that sets the version of the packages and of both
extensions, and two tags on its merge commit: `v<version>` for npm (below) and `typedblite-v<version>` for the
[extensions](#the-vs-code-extensions). Run `nx release version <version or bump>` first (`npm run release:prepare -- --draft`
says which bump the commits ask for), then set the two extension manifests and the
lockfile (`npm install --package-lock-only`): its check fails while only one side has moved.

1. **On a branch, write the release.** In `CHANGELOG.md`, rename `## [Unreleased]` to
   `## [0.1.0-rc.1] - YYYY-MM-DD` and start a new, empty `## [Unreleased]` above it. Then:

   ```bash
   npm exec nx -- release version 0.1.0-rc.1
   ```

   That builds, runs `check-packages`, sets the version in the six manifests and their dependencies on each
   other, updates the lockfile, and commits `chore(release): v0.1.0-rc.1`. It does **not** tag. Run
   `npm run gate`, and open a pull request.
2. **Merge it** (a merge commit, as always).
3. **Tag the merge commit on `main`, push the tag, and start the release workflow on it:**

   ```bash
   git switch main && git pull --ff-only
   git tag -a v0.1.0-rc.1 -m v0.1.0-rc.1
   git push origin v0.1.0-rc.1
   gh workflow run release.yml --ref v0.1.0-rc.1
   ```

4. **Approve the run.** [`release.yml`](../../.github/workflows/release.yml) is one job in the `npm` environment, so
   it waits for approval **before it runs anything**. 🔴 Approving is the last decision: once approved, it checks that
   the tag matches the packages' version and that the changelog has a section for it, runs the build, type-check,
   tests, `check-packages`, `check-api` and `clean-room`, and if they pass publishes with provenance (a stable version
   to the `latest` dist-tag; a prerelease to `latest` and `next` while no stable version holds `latest`, and to `next`
   alone after that) and creates the GitHub Release from the changelog
   section, without asking again. Moving the second tag takes a token, which there no longer is: the run warns
   and names the `npm dist-tag add` commands, to be run by a maintainer who is signed in to npm. A stable release
   leaves `next` where it was, so it is moved the same way if it is to keep up.

🔴 **A successful run does not mean the packages can be installed yet.** With 0.1.0-rc.1, new packages answered 404
for several minutes, `typedblite` showed a `0.0.0-stage` placeholder, and `@typedblite/runtime`'s tarball arrived
last. Wait until `npm install typedblite@<version>` works in an empty directory before announcing, and do not re-run
the job or unpublish in the meantime.

To see what a release would do without doing it:

```bash
npm exec nx -- release version 0.1.0-rc.1 --dry-run   # the version changes, and the commit it would make
npm exec nx -- release publish --dry-run --tag next   # each tarball, and where it would go
```

**Without CI** there is no provenance, because provenance is signed by the CI run. A package can
be published from a laptop (`npm login`, then `npm exec nx -- release publish --tag next`), but it would have
no provenance, and the plan says to publish with it. Whether to wait is the maintainer's call.

## The VS Code extensions

Two extensions, published by `typedblite`: **TypeDBLite** (`apps/vscode`) and the **TypeQLite Theme Bridge**
(`apps/vscode/theme-bridge`), which a remote window needs to color Markdown previews. The two share one version, set in
both `package.json` files, and a manifest test holds them to it. Each has its own `CHANGELOG.md`, and one tag releases
both. They have the same version as the npm packages, since all are one bundle (from
0.3.3), and `npm run check-packages` fails if they differ. A release candidate of the packages, `x.y.z-rc.n`, goes with
the extension at `x.y.z`.

The TypeDBLite extension's first published version is 0.3.1: the editor, notebooks and the debugger are its three
features so far. 1.0.0 is the release that adds the Live Data Graph Explorer, which makes it feature complete.

`npm exec nx -- run typeqlite-vscode:package` builds both, as `apps/vscode/dist/<name>-<version>.vsix`, named by
`vsce` from each manifest. `typeqlite-vscode:e2e` packages them, installs both into a downloaded VS Code and runs its
cases against the installed copies, so it is the check that what would be published works. It runs in the full gate.

### One-time setup

Only the maintainer can do these, once:

1. **The Open VSX namespace `typedblite`.** Sign in to [open-vsx.org](https://open-vsx.org) with GitHub, link an
   Eclipse account and sign the Eclipse Foundation Open VSX Publisher Agreement. *The namespace is verified.*
2. **The first publish of each extension, by hand, with an access token.** Open VSX registers a trusted publisher only
   for an extension that already has a published version. Create a token at
   [open-vsx.org/user-settings/tokens](https://open-vsx.org/user-settings/tokens), then, from an up-to-date `main`:

   ```bash
   read -rs OVSX_PAT && export OVSX_PAT
   npm run deploy:vsx
   unset OVSX_PAT
   ```

   Revoke the token afterwards.
3. **A trusted publisher for each of the two extensions**, `typedblite-workbench` and `typeqlite-theme`, at
   [open-vsx.org/user-settings/trusted-publishers](https://open-vsx.org/user-settings/trusted-publishers), as a
   namespace owner ([the guide](https://github.com/eclipse-openvsx/openvsx/wiki/Trusted-Publishing)). Choose GitHub
   Actions, with these values:

   | Field | Value |
   | --- | --- |
   | Organization or user | `typedblite` |
   | Repository | `typedblite` |
   | Workflow filename | `release-extension.yml` |
   | Environment | `marketplaces` |

   A registration cannot be edited: delete it and make it again. The environment is what limits who can publish,
   because the registration trusts the workflow file on any branch or tag.
4. **The GitHub environment `marketplaces`** has the maintainer as a required reviewer (*created 2026-11-26*). Open
   VSX needs no secret in it.
5. **Optionally, the Visual Studio Marketplace.** Create the publisher `typedblite` at
   [marketplace.visualstudio.com/manage](https://marketplace.visualstudio.com/manage) and an Azure DevOps personal
   access token with the **Marketplace (Manage)** scope, with a short expiry. Save it in the `marketplaces`
   environment as `VSCE_PAT`. Without it the workflow publishes to Open VSX only.

Both marketplaces show the README, and the packaging resolves its relative links from the repository's root, not from
the extension's folder, so they break. A shipped README or changelog links with full URLs, and a manifest test checks it.

### Making a release

1. **On a branch:** set the version in both extensions' `package.json`, rename `## [Unreleased]` in each
   `CHANGELOG.md` to `## [<version>] - YYYY-MM-DD` (saying so if one of them did not change), run `npm run gate`, and
   open a pull request.
2. **Merge it, then tag the merge commit on `main`**, push the tag, and start the workflow on it:

   ```bash
   git switch main && git pull --ff-only
   git tag -a typedblite-v0.3.2 -m typedblite-v0.3.2
   git push origin typedblite-v0.3.2
   gh workflow run release-extension.yml --ref typedblite-v0.3.2
   ```

3. **Approve the run.** [`release-extension.yml`](../../.github/workflows/release-extension.yml) checks the tag
   against both manifests and changelogs, builds, packages and runs the e2e under `xvfb-run`, then waits for approval
   on `marketplaces`. It publishes both `.vsix` files to Open VSX (and to the Visual Studio Marketplace, if `VSCE_PAT`
   is set) and creates the GitHub Release with both attached.

**Pre-releases.** A version is always plain `x.y.z`, because the Marketplace refuses a suffix such as `-rc.1`. To
publish one as a pre-release, end the tag in `-pre` (`typedblite-v0.3.2-pre`). A version published as a pre-release is
used up: the stable release takes a higher number.

**By hand, to Open VSX only:** `npm run deploy:vsx` packages both extensions and publishes both
([`tools/deploy-vsx.mjs`](../../tools/deploy-vsx.mjs)), reading the token from `OVSX_PAT`. It takes `-- --pre-release`
and `-- --dry-run`.

**Checked by hand (2026-11-15):** both extensions package with their marketplace metadata (keywords, gallery banner,
`homepage`, `bugs`, a changelog), and with both versions set to `0.0.2` the `package` and `e2e` targets built,
installed and passed (19 cases) with no other edit. Then back to `0.0.1`. The release-notes step reads each
extension's changelog. The `vsce` and `ovsx` options the workflow uses were checked against `vsce publish --help`
and `ovsx` 1.3.0's source. **Since then:** `release-extension.yml` published 0.3.2 (2026-11-26).

## What has been checked

Run by hand on Linux, Node 24.19, on 2026-11-15:

- `check-packages` and `clean-room` pass, and each of their checks has been seen to fail on a broken package.
- `nx release version 0.1.0-rc.1` for real, without the commit: the five manifests, their internal
  dependencies and the lockfile moved to `0.1.0-rc.1`, and every private workspace package still linked the
  local copy. The clean room passed at that version. Then back to `0.0.1`.
- `nx release publish --dry-run --tag next`: three packages (the CLI is private) to
  `https://registry.npmjs.org/` with the `next` tag.
- The workflow's version, release-notes, npm-version and dist-tag logic, run as shell.

**The first release (2026-11-27):** `release.yml` published `0.1.0-rc.1` of all six packages with provenance and
created the GitHub Release. `npm install typedblite@next` from the registry, then `--exec` of a `define`, worked on
Windows. CI's `clean-room` job runs the packed tarballs on Linux (Node 24 and 22.16.0), and on macOS and Windows
without failing the run.

**The second release (2026-11-29):** `release.yml` published `0.1.0-rc.2` of all six packages with provenance, to the
`next` tag, and created the GitHub Release. `npm install typedblite@0.1.0-rc.2` from the registry then worked on
Linux.

**The third release (2026-11-29):** the same way, to the `next` tag. A fresh install from the registry worked a few
minutes after the run ended.

**The first stable release (2026-11-29):** `0.3.3` of the six packages to `latest`, and of both extensions to Open
VSX, from two tags on one commit.

**The second stable release, `0.3.4` (2026-11-29):** the first by trusted publishing. The first run was refused
with `OIDC permission denied`, until `npm publish` was allowed for each package's publisher; the re-run published all
six to `latest`. A fresh `npm install typedblite@0.3.4` from the registry then worked on Linux. Both extensions went to
Open VSX at `0.3.4`.

**Not checked:** the clean room against the published packages.
