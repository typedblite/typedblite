# @typedblite/document-store-infrastructure

The TypeDBLite-backed repository for document-store (`@typedblite/node-host`), its TypeQLite schema, and
`DocumentStoreRuntimeModule`, the module a composition root imports. Given a project root, the store goes to
`<root>/.mvp/document-store`; it also takes an explicit `storagePath` or `inMemory: true`, and never defaults to
memory silently.

Part of [@typedblite/data-store](../../../apps/data-store). See the repository's [AGENTS.md](../../../AGENTS.md) for the layer rules.
