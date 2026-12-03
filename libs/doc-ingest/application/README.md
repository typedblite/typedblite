# @typedblite/doc-ingest-application

The documentation ingest's use case: the `documentation.ingest` command, its handler and its tool operation
(`@devx-micro/app-runtime`), written against a corpus-reader port. **It reads no files**: the infrastructure library implements
the port, so this layer can be tested with a corpus that is only a list of strings.

Part of the [doc-graph initiative](../../../docs/planning/doc-graph/doc-graph.initiative.md), governed by
[ADR-016](../../../docs/architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md). See the
repository's [AGENTS.md](../../../AGENTS.md) for the layer rules.
