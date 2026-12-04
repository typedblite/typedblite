import { HostRequestError } from '../host/host-client.js';
import type { StoreReader } from './store.js';

/** What a content search found, as the ids of the documents it matched. */
export interface SearchResult {
  readonly text: string;
  /** The ids the store returned: at most the limit asked for. */
  readonly ids: readonly string[];
  /** Everything the search matched before the limit, so a page can be told from the whole. */
  readonly total: number;
  /** Why the store refused the text, in its own words, and nothing else was searched. */
  readonly refused?: string;
}

/** The longest search text taken from a webview, which is outside the extension's trust. */
export const MAX_SEARCH_TEXT = 200;

interface SearchAnswer {
  readonly hits: readonly { readonly documentId: string }[];
  readonly total: number;
}

/**
 * Search the content of the store's documents (`document.search`, a query). The store refuses some text by name (`~` and `^`, which it
 * does not have), and that refusal is **returned** with its reason, because it is the user's text that was wrong and not the editor that
 * failed. Anything else that goes wrong (the process dying) is thrown.
 */
export async function searchDocuments(read: StoreReader, text: string, limit: number): Promise<SearchResult> {
  const trimmed = text.trim();
  if (trimmed === '') return { text: trimmed, ids: [], total: 0 };
  try {
    // `limit` is a field of the criteria: the store refuses it beside them (`INVALID_INPUT`), which the e2e found.
    const answer = await read<SearchAnswer>('document.search', { criteria: { text: trimmed, limit } });
    return { text: trimmed, ids: answer.hits.map((hit) => hit.documentId), total: answer.total };
  } catch (error) {
    if (error instanceof HostRequestError) return { text: trimmed, ids: [], total: 0, refused: error.message };
    throw error;
  }
}
