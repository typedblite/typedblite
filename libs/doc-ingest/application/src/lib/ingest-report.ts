import type { DocumentKind, Problem } from '@typedblite/doc-ingest-domain';

import type { CorpusExclusion, CorpusUnreadable } from './corpus-reader.js';

/** How many documents of one kind were added, updated or left alone. */
export interface KindCounts {
  readonly added: number;
  readonly updated: number;
  readonly unchanged: number;
}

/** What the run did to the documentation graph's nodes. `removed` is the nodes of retired documents. */
export interface NodeCounts {
  readonly added: number;
  readonly updated: number;
  readonly unchanged: number;
  readonly removed: number;
}

/** What the run did to its edges. `removed` is the outgoing edges a document's text no longer draws; an edge that went with a retired node is counted by the node. */
export interface EdgeCounts {
  readonly added: number;
  readonly removed: number;
  readonly unchanged: number;
}

/** A stored document the ingest removed because it is no longer on disk, or because its path now belongs to another id. */
export interface RetiredDocument {
  readonly documentId: string;
  readonly path: string;
}

/** A file that was read and **not** stored, and why. The run goes on without it. */
export interface NotIngested {
  readonly path: string;
  readonly reason: string;
}

/**
 * What an ingest did and what it could not make sense of (ADR-016 D10). **Problems are data**: the run succeeded and exits 0
 * unless it could not run at all, so a caller reads this to learn what to fix.
 */
export interface IngestReport {
  /** The path asked for, project-relative (`''` is the project root), and whether it was a folder, which is what makes it sweep. */
  readonly scope: { readonly path: string; readonly folder: boolean };
  /** Markdown files read. Equals documents stored plus `notIngested`, less nothing. */
  readonly filesRead: number;
  readonly added: number;
  readonly updated: number;
  readonly unchanged: number;
  /** The same three counts, by document kind. A kind with no documents in this run is absent. */
  readonly byKind: Readonly<Partial<Record<DocumentKind, KindCounts>>>;
  readonly retired: readonly RetiredDocument[];
  /** The graph the documents were projected into: `<namespace>:documentation` (ADR-016 D7). */
  readonly graph: string;
  readonly nodes: NodeCounts;
  readonly edges: EdgeCounts;
  /** Read from disk but not stored: the store refused it, or its id could not be made. */
  readonly notIngested: readonly NotIngested[];
  /** `.md` files the reader could not open. They are not retired: they are still on disk. */
  readonly unreadable: readonly CorpusUnreadable[];
  /** Directories and links the walk did not enter, **named**, so a silent skip cannot hide a corpus. */
  readonly excluded: readonly CorpusExclusion[];
  readonly problems: {
    readonly malformedFrontMatter: readonly Problem[];
    readonly unknownKinds: readonly Problem[];
    readonly invalidFacetNames: readonly Problem[];
    /** `unresolved-reference` and `ambiguous-reference`: the problem's `type` tells them apart. */
    readonly references: readonly Problem[];
    readonly links: readonly Problem[];
  };
}
