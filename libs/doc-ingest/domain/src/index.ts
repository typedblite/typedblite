// The extraction's output is a `StoredDocument` ready for `document.add`, so these are the document store's types, not copies.
export type { DocumentFacet, DocumentKind, StoredDocument } from '@typedblite/document-store-domain';

export type { Problem, ProblemType } from './lib/problems.js';
export { normaliseText, splitFrontMatter } from './lib/front-matter.js';
export type { FrontMatterBlock, SplitFrontMatter } from './lib/front-matter.js';
export { parseFrontMatter } from './lib/yaml-subset.js';
export type { FrontMatterEntry, ParsedFrontMatter } from './lib/yaml-subset.js';
export { parseHeaderBlock } from './lib/header-block.js';
export { readMetadata } from './lib/metadata.js';
export type { Metadata, MetadataSource } from './lib/metadata.js';
export { titleOf } from './lib/title.js';
export { kindFromPath, kindOf } from './lib/kind.js';
export type { ResolvedKind } from './lib/kind.js';
export { identityOf } from './lib/identity.js';
export type { DocumentIdentity } from './lib/identity.js';
export { normalisePath } from './lib/path.js';
export { facetsOf } from './lib/facets.js';
export type { Facets } from './lib/facets.js';
export { isReferenceKey, REFERENCE_KEYS, referencesOf } from './lib/references.js';
export type { Reference, ReferenceKey } from './lib/references.js';
export { referenceProblem, resolveReference } from './lib/resolve-reference.js';
export type { KnownDocument, Resolution } from './lib/resolve-reference.js';
export { linksOf } from './lib/links.js';
export type { Link } from './lib/links.js';
export { linkProblem, resolveLink, targetPath } from './lib/resolve-link.js';
export type { LinkResolution } from './lib/resolve-link.js';
export { extractDocument, LINK_LABEL, resolveEdges } from './lib/extract.js';
export type { Edge, ExtractInput, Extraction, ResolvedEdges } from './lib/extract.js';
