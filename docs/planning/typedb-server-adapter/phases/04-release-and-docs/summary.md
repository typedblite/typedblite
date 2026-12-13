---
kind: summary
status: complete
feature: typedb-server-adapter
phase: 04-release-and-docs
---

# Phase 04 — Release and docs: Summary

**Closed:** 2026-12-13 · **Branch:** `claude/project-thread-nctrkf`, into `main` by pull request (the session could
push only to that branch) · **Checklist:** [checklist.md](checklist.md)

## Goal

Make `@typedblite/typedb-server` ready to publish with the rest of the bundle, and write down how to use it and what
differs on a server.

## What was built

- **The adapter is a published package**: not private, in `tools/publishable.mjs` and `release.projects` (18
  packages), its own dependencies at the bundle's version, its API in the reference, and a clean-room check from its
  tarball.
- **The data store depends on it**, and still loads it only when the stores run on a server.
- **The guide section** [On a TypeDB server](../../../../guides/embedding-the-runtime.md#on-a-typedb-server), the
  server differences in [Known limitations](../../../../guides/known-limitations.md#on-a-typedb-server), ADR-002's
  amendment for its first network adapter, and the changelog for the next release.

## Findings

1. **`check-api` had not seen the adapter before**, and found two gaps a published package must not have: an internal
   type reachable through the specs' hook, and an undocumented field. Both fixed without changing the API.
2. **A new package's first publish needs a token.** npm gives a trusted publisher only to a package that exists, so the
   first release with the adapter needs the maintainer's step 4 and step 5 from Releasing.
3. **The changelog was empty since `1.0.0`.** It now lists everything released since, so the release pull request
   carries written notes rather than commit subjects.

## Not done

- Publishing. The next release (a minor, from the `feat` commits since `v1.0.0`) publishes the adapter; the release pull
  request, the tags and the `npm` approval are the founder's.
- Uniqueness across processes on one server (one writer per database), and issue 213's change log over a proxy: both
  separate decisions, as Phase 03 recorded.

## Exit evidence

- Fresh clone and `npm ci`: `npm run build` (33 tasks), `npm run check-packages` (18 packages, "Every package ships
  what it should"), `npm run check-api` (clean), `npm run clean-room` (7 of 7, with the adapter's new check).
- `typecheck` and `test`: `typedblite-typedb-server` 105 specs, `data-store` 145.
- The website's `build-site` and `check-site.mjs` with the package's new page.
- The live-server evidence is Phase 03's (stores 87 of 87, contract 27 of 27 on TypeDB 3.10.4); this phase changed no
  adapter behavior.

## Handoff

The feature is done once the release that includes the adapter is published. After it, the definition of done's first
item can be ticked, and the feature document's status set to `complete`.
