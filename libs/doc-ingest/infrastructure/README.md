# @typedblite/doc-ingest-infrastructure

The documentation ingest's only file-system code: it reads the Markdown files under a path, inside the project root, and never
writes one. It implements the application's corpus-reader port and provides the runtime module a composition root imports.

Part of the [doc-graph initiative](../../../docs/planning/doc-graph/doc-graph.initiative.md), governed by
[ADR-016](../../../docs/architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md). See the
repository's [AGENTS.md](../../../AGENTS.md) for the layer rules.
