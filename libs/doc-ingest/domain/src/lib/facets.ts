import { normaliseFacet, type DocumentFacet } from '@typedblite/document-store-domain';

import type { Problem } from './problems.js';
import type { FrontMatterEntry } from './yaml-subset.js';

export interface Facets {
  readonly facets: readonly DocumentFacet[];
  readonly problems: readonly Problem[];
}

/**
 * Facets from keys (ADR-016 D4). A key is the facet name; a scalar gives one facet and a list gives **one facet per item**, never
 * a list in one facet, because an exact match is the only way a facet is read. Names and values go through the document store's
 * own `normaliseFacet` (lower-cased, trimmed), so what is stored is what the store would have made of it.
 *
 * Every key becomes facets, `title` and `kind` included: the document's own fields are read from them, but a search by facet
 * finds them too. A key that cannot be a facet name (empty, or carrying the `:` that separates name from value in storage) is a
 * named problem and the other keys are kept. An empty value, such as a `''` item, gives no facet. The same name and value twice
 * give one.
 */
export function facetsOf(entries: readonly FrontMatterEntry[], file: string): Facets {
  const facets: DocumentFacet[] = [];
  const seen = new Set<string>();
  const problems: Problem[] = [];

  for (const entry of entries) {
    for (const value of entry.values) {
      if (value.trim() === '') continue;
      let facet: DocumentFacet;
      try {
        facet = normaliseFacet({ name: entry.key, value });
      } catch {
        problems.push({
          type: 'invalid-facet-name',
          file,
          line: entry.line,
          detail: `"${entry.key}" cannot be a facet name: it is empty or contains ':'`,
        });
        break;
      }
      const identity = `${facet.name}\u0000${facet.value}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      facets.push(facet);
    }
  }
  return { facets, problems };
}
