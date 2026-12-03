import { computeRevision, type EntityState, type Revision } from '@typedblite/content-revision';

import { facetToAttribute, normalised, type StoredDocument } from './document.js';

/** The entity type a document is stored as, and so the `type` of the state its revision is taken over. */
export const DOCUMENT_ENTITY_TYPE = 'document';

/**
 * The state a document's revision covers (ADR-016 D12): its title, kind, path, body, **one attribute per facet** and **one per
 * tag**, and nothing else. Notably **not the id**, which is the document's identity and not its content, and **not the revision**,
 * which is what is being calculated. The library sorts attributes, so the order of facets and tags changes nothing.
 *
 * It is taken over the *normalised* document (facets and tags lower-cased and trimmed), because a revision describes the content
 * as it is stored, and the store stores it normalised: `Status:Accepted` and `status:accepted` are one document, so one revision.
 */
export function documentState(document: StoredDocument): EntityState {
  const stored = normalised(document);
  return {
    type: DOCUMENT_ENTITY_TYPE,
    attributes: [
      { type: 'doc-title', value: stored.title },
      { type: 'doc-kind', value: stored.kind },
      { type: 'doc-path', value: stored.path },
      { type: 'doc-body', value: stored.body },
      ...stored.facets.map((facet) => ({ type: 'doc-facet', value: facetToAttribute(facet) })),
      ...stored.tags.map((tag) => ({ type: 'doc-tag', value: tag })),
    ],
    roles: [],
  };
}

/**
 * The revision a document is given: `computeRevision` over {@link documentState}, with the document's current revision as the
 * parent. **Calculated by the store inside the write, never supplied by a caller**, so a stored revision always describes the
 * stored content, whoever wrote the document.
 *
 * The same content on the same parent gives the same revision on every node, which is why it is derived and not random. A
 * document with no parent (a new one, or one stored before revisions existed) is `1-<digest>`.
 */
export function documentRevision(document: StoredDocument, parent?: Revision): Revision {
  return computeRevision({ state: documentState(document), ...(parent ? { parent } : {}) });
}
