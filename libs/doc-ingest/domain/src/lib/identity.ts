import { namespacedId, type DocumentKind } from '@typedblite/document-store-domain';

import { baseName, normalisePath } from './path.js';

export interface DocumentIdentity {
  /** Project-relative, forward slashes on every platform. */
  readonly path: string;
  /** `<namespace>:<local-id>`. */
  readonly documentId: string;
}

/**
 * The id and path a document is stored under (ADR-016 D6).
 *
 * An ADR's local id is its file name without `.md`, so it stays `adr-015-…` wherever the ADRs are kept. Every other document's is
 * its project-relative path without a leading `docs/` and without `.md`, so two `README.md` files in different folders are two
 * documents. The id is built by the document store's own `namespacedId`, which refuses a colon in the local id and a bad
 * namespace: those, and an empty path, are the only inputs this library throws on.
 *
 * Not lower-cased, and not slugged: the id is the path the author wrote, so it can be found again from the file.
 */
export function identityOf(rawPath: string, kind: DocumentKind, namespace?: string): DocumentIdentity {
  const path = normalisePath(rawPath);
  const local = kind === 'adr' ? withoutExtension(baseName(path)) : withoutExtension(path.replace(/^docs\//, ''));
  return { path, documentId: namespacedId(local, namespace) };
}

const withoutExtension = (name: string): string => name.replace(/\.md$/i, '');
