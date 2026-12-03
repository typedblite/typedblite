import type { StoredDocument } from '@typedblite/document-store-domain';

import { facetsOf } from './facets.js';
import { identityOf } from './identity.js';
import { kindOf } from './kind.js';
import { linksOf, type Link } from './links.js';
import { readMetadata, type MetadataSource } from './metadata.js';
import { normalisePath } from './path.js';
import type { Problem } from './problems.js';
import { referencesOf, type Reference } from './references.js';
import { linkProblem, resolveLink } from './resolve-link.js';
import { referenceProblem, resolveReference, type KnownDocument } from './resolve-reference.js';
import { titleOf } from './title.js';

export interface ExtractInput {
  /** The project-relative path of the file. Backslashes are accepted and stored as forward slashes. */
  readonly path: string;
  /** The file's text, as read. A BOM and CRLF are handled here, not by the caller. */
  readonly markdown: string;
  /** The project's namespace (`<namespace>:<local-id>`). Omitted, the document store's default. */
  readonly namespace?: string;
}

/**
 * Everything one file says, and nothing resolved: the report of Phase 02 and the graph projection of Phase 03 are built from this.
 *
 * - `document` is ready for `document.add`: its `body` is the normalised text, so the same file is the same revision everywhere.
 * - `references` and `links` are what the file points at, as written. Resolving them needs the other documents, so it is a
 *   separate step ({@link resolveEdges}) that takes the set.
 * - `problems` is everything the file could not be read for, as data. An empty list is a clean file. Nothing here is thrown.
 */
export interface Extraction {
  readonly document: StoredDocument;
  /** Where the metadata came from: the front matter, the header-block fallback, or nowhere. */
  readonly source: MetadataSource;
  readonly references: readonly Reference[];
  readonly links: readonly Link[];
  readonly problems: readonly Problem[];
}

/**
 * Read one file. Pure: no I/O, no clock, and the same input gives the same output.
 *
 * Throws only for an input it cannot identify at all: an empty path, a namespace that is not one segment, or a path with a colon.
 * A file that is malformed in any way is still a document, with a problem saying how.
 */
export function extractDocument(input: ExtractInput): Extraction {
  const path = normalisePath(input.path);
  const metadata = readMetadata(input.markdown, path);
  const resolvedKind = kindOf(metadata.entries, path);
  const { documentId } = identityOf(path, resolvedKind.kind, input.namespace);
  const { facets, problems: facetProblems } = facetsOf(metadata.entries, path);

  return {
    document: {
      documentId,
      title: titleOf(metadata.entries, metadata.rest, path),
      kind: resolvedKind.kind,
      path,
      body: metadata.text,
      facets,
      tags: [],
    },
    source: metadata.source,
    // Only front matter's values are references: a header block's are prose, with links and qualifiers in them.
    references: metadata.source === 'front-matter' ? referencesOf(metadata.entries) : [],
    links: linksOf(metadata.rest, metadata.restFirstLine),
    problems: [...metadata.problems, ...resolvedKind.problems, ...facetProblems],
  };
}

/** One edge of the graph projection, not yet written. The id is deterministic: the same relation is the same edge on every run. */
export interface Edge {
  /** `<fromDocumentId>|<label>|<toDocumentId>` (ADR-016 D7). */
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** The reference key, or `links-to` for a link. */
  readonly label: string;
}

export interface ResolvedEdges {
  readonly edges: readonly Edge[];
  readonly problems: readonly Problem[];
}

export const LINK_LABEL = 'links-to';

const edge = (from: string, label: string, to: string): Edge => ({ id: `${from}|${label}|${to}`, from, to, label });

/**
 * Resolve an extraction's references and links against the documents the caller knows. The set is the caller's to build (the
 * files of this run, the documents already stored, or both); this reads nothing. A reference or link that resolves to no document
 * or to several is a problem and draws no edge, and so is nothing drawn to the document itself. The same relation twice is
 * one edge.
 */
export function resolveEdges(extraction: Extraction, known: readonly KnownDocument[]): ResolvedEdges {
  const { documentId, path } = extraction.document;
  const edges = new Map<string, Edge>();
  const problems: Problem[] = [];

  for (const reference of extraction.references) {
    const resolution = resolveReference(reference.token, known, documentId);
    const problem = referenceProblem(reference, resolution, path);
    if (problem) problems.push(problem);
    if (resolution.status === 'resolved') {
      const drawn = edge(documentId, reference.key, resolution.documentId);
      edges.set(drawn.id, drawn);
    }
  }
  for (const link of extraction.links) {
    const resolution = resolveLink(link, path, known, documentId);
    const problem = linkProblem(link, resolution, path);
    if (problem) problems.push(problem);
    if (resolution.status === 'resolved') {
      const drawn = edge(documentId, LINK_LABEL, resolution.documentId);
      edges.set(drawn.id, drawn);
    }
  }
  return { edges: [...edges.values()], problems };
}
