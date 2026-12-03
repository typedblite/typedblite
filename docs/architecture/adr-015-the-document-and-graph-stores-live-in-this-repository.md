---
kind: adr
status: accepted
date: 2026-12-02
decision-owners: [Founder, TypeDBLite maintainers]
amends: [adr-011]
---

# ADR-015: The document and graph stores live in this repository

- **Status:** Accepted on 2026-12-02. The founder asked on 2026-12-02 for the stores to move here from
  a private repository, and accepted S1 to S3 below as written, including the amendment to ADR-011 D2.
- **Date:** 2026-12-02
- **Decision owners:** Founder; TypeDBLite maintainers
- **Amends:** [ADR-011](adr-011-the-workbench-runs-typeqlite-in-a-separate-engine-host-process.md) D2 (where NestJS
  may be used).

---

## Context

The document store, the graph store and the `data-store` binary over them were built in a private application's
repository, then moved to another private repository with their history, and now come here with it. They are NestJS CQRS contexts in three layers (domain, application,
infrastructure), written against `@typedblite/node-host`, and their composition root takes its transports from
`@devx-micro/app-*`, as the engine host does.

ADR-011 D2 let NestJS into this repository fenced into `apps/engine-host`, so that `@typedblite/runtime`,
`@typedblite/language` and the published CLI never take it. The stores' application and infrastructure layers, and
their binary, use NestJS by design.

## Decision

**S1. The stores live here, at the repository's flat layout.** `libs/persistence-domain`,
`libs/{document,graph}-store-{domain,application,infrastructure}` and `apps/data-store`, with their history.

**S2. They are published in the bundle.** All eight are in `release.projects` and `tools/publishable.mjs`, at the
bundle's version, and depend on each other and on `@typedblite/node-host` and `@typedblite/runtime` exactly, as the
other published packages do.

**S3. NestJS may also be used in the stores' application and infrastructure layers and in `apps/data-store`.**
This amends ADR-011 D2. Its purpose stands: `@typedblite/runtime`, `@typedblite/language`, `@typedblite/session`,
`@typedblite/node-host` and the CLI still take no dependency on NestJS, and neither does any `*-domain` library.
The stores use the NestJS major version the engine host uses, so the workspace has one copy.

## Consequences

- A user who installs `typedblite` or `@typedblite/runtime` still gets no NestJS.
- A release versions and publishes fourteen packages, not six.
- The stores' comments cite this repository's ADRs (ADR-002, ADR-003, ADR-004) where those carry the same
  decision. Citations of the original repository's other records were reworded or removed, because nobody
  here can read them.
