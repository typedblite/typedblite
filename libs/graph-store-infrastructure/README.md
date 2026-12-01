# @typedblite/graph-store-infrastructure

The TypeDBLite-backed repository for graph-store (`@typedblite/node-host`), its TypeQLite schema, and
`GraphStoreRuntimeModule`, the module a composition root imports. It takes an explicit
`storagePath` (created if missing), your own `engine`, or `inMemory: true`, and never defaults to memory silently. Where
that path lives is the composition root's choice.

Part of [@typedblite/data-store](../../../apps/data-store). See the repository's [AGENTS.md](../../../AGENTS.md) for the layer rules.
