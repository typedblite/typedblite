// The packages TypeDBLite publishes to npm, in dependency order (a package before its dependants).
// `tools/check-packages.mjs` checks this list against `release.projects` in nx.json, so the two cannot drift.
// The VS Code extension is published to the Marketplace and Open VSX, not npm, and is not here.
export const PUBLISHABLE = [
  { project: 'content-revision', dir: 'libs/content-revision' },
  { project: 'typeqlite-language', dir: 'libs/language' },
  { project: 'typedblite-runtime', dir: 'libs/runtime' },
  { project: 'typedblite-session', dir: 'libs/session' },
  { project: 'typedblite-node-host', dir: 'libs/node-host' },
  { project: 'typedblite-typedb-server', dir: 'libs/typedb-server' },
  { project: 'typedblite', dir: 'apps/cli' },
  { project: 'persistence-domain', dir: 'libs/persistence/domain' },
  { project: 'document-store-domain', dir: 'libs/document-store/domain' },
  { project: 'graph-store-domain', dir: 'libs/graph-store/domain' },
  { project: 'doc-ingest-domain', dir: 'libs/doc-ingest/domain' },
  { project: 'document-store-application', dir: 'libs/document-store/application' },
  { project: 'graph-store-application', dir: 'libs/graph-store/application' },
  { project: 'doc-ingest-application', dir: 'libs/doc-ingest/application' },
  { project: 'document-store-infrastructure', dir: 'libs/document-store/infrastructure' },
  { project: 'graph-store-infrastructure', dir: 'libs/graph-store/infrastructure' },
  { project: 'doc-ingest-infrastructure', dir: 'libs/doc-ingest/infrastructure' },
  { project: 'data-store', dir: 'apps/data-store' },
];

// The libraries that are never published and still take the bundle's version, so every `@typedblite/*` library says the same thing.
// `release.projects` in nx.json names these as well, so `nx release version` bumps them with the rest; `check-packages` holds each to
// `private: true` and to the bundle's version. `release.yml` publishes `PUBLISHABLE` only.
export const LOCKSTEP_PRIVATE = [
  { project: 'typedblite-explorer', dir: 'libs/explorer' },
  { project: 'typedblite-debugger', dir: 'libs/debugger' },
  { project: 'typedblite-notebook', dir: 'libs/notebook' },
];

// Every published manifest points here. Moving the repository is a change to this line and to the manifests,
// which the check then holds to it.
export const REPOSITORY = 'https://github.com/typedblite/typedblite';
