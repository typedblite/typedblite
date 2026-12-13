---
kind: checklist
status: complete
feature: typedb-server-adapter
phase: 04-release-and-docs
---

# Phase 04 — Release and docs

**Branch:** `claude/project-thread-nctrkf`, from `main` (the session that built this phase could push only to that
branch) · **Feature:** [TypeDB server adapter](../../typedb-server-adapter.feature.md) · **Governed by:**
[ADR-019](../../../../architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md)

**Goal.** Make `@typedblite/typedb-server` ready to publish with the rest of the bundle, and write down how to use it
and what differs on a server. Merging, the release pull request, tagging and publishing each wait on the founder.

## The package joins the release

- [x] `private` dropped from `libs/typedb-server/package.json`; its dependencies on `node-host` and `runtime` at the
      bundle's exact version (`1.0.0`), as `check-packages` requires of a published package
- [x] Added to `tools/publishable.mjs` after `node-host` (dependency order) and to `release.projects` in `nx.json`:
      18 published packages
- [x] The data store depends on it at the bundle's version (was a development dependency, Phase 03's handoff). It still
      imports it only for `--engine typedb`, so a store kept in files loads nothing of the server's; the error for a
      missing install now says to install it beside the data store
- [x] Lockfile updated (`npm install --package-lock-only`)
- [x] API reference: the entry point is in `typedoc.json` and `tsconfig.typedoc.json`. `check-api` found two gaps,
      fixed: the specs' symbol-keyed hook named the internal `TypeDbClient` (now `@internal`), and
      `TypeDBServerAnswer.rows` had no doc comment. The entry point's values were already pinned by
      `test/public-api.test.ts`
- [x] Clean room: a new check installs the tarball, loads the adapter, and connects to an address where nothing
      listens: the connect fails, and the password is not in the message. The published declarations are type-checked
      with the adapter's types
- [x] The website publishes the package README (`packages/typedb-server`, `apps/website/scripts/content-map.mjs`)

## The docs

- [x] Guide: [On a TypeDB server](../../../../guides/embedding-the-runtime.md#on-a-typedb-server) in Embedding the
      runtime: install, connect, the options, how each call runs on a server, cells and errors, and what differs from
      a local store
- [x] [Known limitations](../../../../guides/known-limitations.md#on-a-typedb-server): the full list of server
      differences, no longer "not published yet"
- [x] [Versions and compatibility](../../../../guides/compatibility.md): the package is in the bundle; TypeDB 3.10.4 is
      the tested server version (ADR-019 D9)
- [x] ADR-002: "Amendment — 2026-12-13: the first network adapter", and an "Amended by" line
- [x] The package README (install, links to the guide, the differences), the root README's package table, the data
      store README (the "not published" line replaced by a link to the guide), `SECURITY.md`'s scope
- [x] `AGENTS.md`: the layout and dependency graphs, the project entry, eighteen published packages
- [x] `CHANGELOG.md` `[Unreleased]`: the adapter, the data store's `--engine typedb`, the document store without a
      change log, the stores' `@card(0..)` (everything released since `v1.0.0`), so the release notes are written, not
      drafted from commit subjects
- [x] [Releasing](../../../../development/releasing.md): the first release with the adapter needs a token for its
      first publish and a trusted publisher after it
- [x] Issue 213 (a change log kept by a proxy in front of TypeDB) linked from the guide as a separate idea, not built

## Before review

- [x] From a fresh clone and install (no `out/`, no build info): `npm run build`, `check-packages` (18 packages ship
      what they should), `check-api`, `clean-room` (7 of 7)
- [x] `typecheck` and `test` on `typedblite-typedb-server` (105) and `data-store` (145)
- [x] The website builds with the new page, and its link check passes
- [x] The feature document: Phase 04 row, status, definition of done, Deferred
- [x] `summary.md` for this phase, status `complete`
- [x] A pull request into `main` for the founder's review; merging waits for his word

## After merge (the founder's)

- [ ] Merge the pull request. The release workflow then opens `chore(release): v<version>` (a minor: the commits since
      `v1.0.0` include `feat`)
- [ ] The adapter's first publish by a token, then its trusted publisher ([Releasing](../../../../development/releasing.md), steps 4 and 5)
- [ ] Merge the release pull request and approve the `npm` run
