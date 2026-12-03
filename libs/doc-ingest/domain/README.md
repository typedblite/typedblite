# @typedblite/doc-ingest-domain

The documentation ingest's domain: **a file's path and text in; a document, its facets, its references and its links out.**
Pure functions. No file system, no store, no framework: the ingest command that reads a folder and writes the stores is a
later layer, and it calls this.

Part of the [doc-graph initiative](../../../docs/planning/doc-graph/doc-graph.initiative.md), governed by
[ADR-016](../../../docs/architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md). See the
repository's [AGENTS.md](../../../AGENTS.md) for the layer rules.
