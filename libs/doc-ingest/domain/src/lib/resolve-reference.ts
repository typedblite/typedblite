import { baseName } from './path.js';
import type { Problem } from './problems.js';
import type { Reference } from './references.js';

/** What the resolver needs to know of a document: no store, no file, just the identity it would be stored under. */
export interface KnownDocument {
  readonly documentId: string;
  readonly path: string;
}

export type Resolution =
  | { readonly status: 'resolved'; readonly documentId: string }
  /** The one match was the document itself: no edge, and not a problem. */
  | { readonly status: 'self' }
  | { readonly status: 'unresolved' }
  | { readonly status: 'ambiguous'; readonly candidates: readonly string[] };

const lower = (text: string) => text.trim().toLowerCase();

const localIdOf = (documentId: string) => documentId.slice(documentId.indexOf(':') + 1);

/** The file name without `.md` and without a kind suffix: `doc-ingest.feature.md` is `doc-ingest`. */
const stemOf = (path: string) => baseName(path).replace(/\.md$/i, '').replace(/\.(feature|initiative|tql)$/i, '');

/**
 * Resolve a reference token against the documents the caller knows (ADR-016 D7). The function takes the set and reads no store.
 *
 * A token matches a document when its local id **equals** the token, or **starts with the token and a `-`** (`adr-008` finds
 * `adr-008-the-editor`), or its file name without its kind suffix equals the token (`doc-ingest` finds `doc-ingest.feature.md`).
 * Case is ignored. **Exactly one** match resolves. Zero is unresolved and several is ambiguous: neither guesses, and neither
 * draws an edge. A document that matches only itself is `self`, which draws none either.
 */
export function resolveReference(token: string, known: readonly KnownDocument[], selfId: string): Resolution {
  const wanted = lower(token);
  if (wanted === '') return { status: 'unresolved' };

  const matches = known.filter((document) => {
    const local = lower(localIdOf(document.documentId));
    return local === wanted || local.startsWith(`${wanted}-`) || lower(stemOf(document.path)) === wanted;
  });

  if (matches.length === 0) return { status: 'unresolved' };
  if (matches.length > 1) return { status: 'ambiguous', candidates: matches.map((match) => match.documentId) };
  const only = matches[0] as KnownDocument;
  return only.documentId === selfId ? { status: 'self' } : { status: 'resolved', documentId: only.documentId };
}

/** The problem an unresolved or ambiguous reference is reported as, or `undefined` when there is nothing to report. */
export function referenceProblem(reference: Reference, resolution: Resolution, file: string): Problem | undefined {
  if (resolution.status === 'unresolved') {
    return {
      type: 'unresolved-reference',
      file,
      line: reference.line,
      detail: `${reference.key}: "${reference.token}" matches no document, so it draws no edge`,
    };
  }
  if (resolution.status === 'ambiguous') {
    return {
      type: 'ambiguous-reference',
      file,
      line: reference.line,
      detail: `${reference.key}: "${reference.token}" matches ${resolution.candidates.length} documents (${resolution.candidates.join(', ')}), so it draws no edge`,
    };
  }
  return undefined;
}
