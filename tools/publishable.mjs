// The packages TypeDBLite publishes to npm, in dependency order (a package before its dependants).
// `tools/check-packages.mjs` checks this list against `release.projects` in nx.json, so the two cannot drift.
// The VS Code extension is published to the Marketplace and Open VSX, not npm, and is not here.
export const PUBLISHABLE = [
  { project: 'content-revision', dir: 'libs/content-revision' },
  { project: 'typeqlite-language', dir: 'libs/language' },
  { project: 'typedblite-runtime', dir: 'libs/runtime' },
  { project: 'typedblite-session', dir: 'libs/session' },
  { project: 'typedblite-node-host', dir: 'libs/node-host' },
  { project: 'typedblite', dir: 'apps/cli' },
  { project: 'typedblite-persistence-domain', dir: 'libs/persistence-domain' },
  { project: 'typedblite-document-store-domain', dir: 'libs/document-store-domain' },
  { project: 'typedblite-graph-store-domain', dir: 'libs/graph-store-domain' },
  { project: 'typedblite-document-store-application', dir: 'libs/document-store-application' },
  { project: 'typedblite-graph-store-application', dir: 'libs/graph-store-application' },
  { project: 'typedblite-document-store-infrastructure', dir: 'libs/document-store-infrastructure' },
  { project: 'typedblite-graph-store-infrastructure', dir: 'libs/graph-store-infrastructure' },
  { project: 'typedblite-data-store', dir: 'apps/data-store' },
];

// Every published manifest points here. Moving the repository is a change to this line and to the manifests,
// which the check then holds to it.
export const REPOSITORY = 'https://github.com/typedblite/typedblite';
