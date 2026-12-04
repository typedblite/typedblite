import { isFiltering, visibleIds, type FilterSelection } from './facets.js';
import type { GraphModel } from './model.js';
import type { SearchResult } from './search.js';

/**
 * What the panel shows of the graph it was drawn: which nodes are visible, which are highlighted, which is selected. The extension
 * decides it here and the panel only applies it (as the graph explorer's `focus` does, ADR-017 D7), so it is proven without pixels.
 */
export interface Focus {
  /** The ids that stay visible, or `null` when no filter hides anything. */
  readonly visible: readonly string[] | null;
  /** The nodes a search matched, among the visible. */
  readonly highlight: readonly string[];
  readonly selected: string | null;
  /** Said under the search box: how many matched, and how many of those are drawn; or why the store refused the text. */
  readonly notice?: string;
}

export interface FocusInput {
  readonly selection: FilterSelection;
  readonly search?: SearchResult;
  readonly selected: string | null;
}

const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

/**
 * 🔴 **A search keeps what the filter keeps.** A hit is highlighted only if the filter shows it, so the same facets narrow a search and a
 * graph alike (the feature's definition of done), and only if it is drawn: the store can match a document the node limit left out.
 */
export function focusOf(model: GraphModel, input: FocusInput): Focus {
  const visible = visibleIds(model.nodes, input.selection);
  const shown = visible === null ? null : new Set(visible);
  const drawn = new Set(model.nodes.map((node) => node.id));
  const { search } = input;
  const hits = search === undefined ? [] : search.ids.filter((id) => drawn.has(id) && (shown === null || shown.has(id)));
  const selected = input.selected !== null && drawn.has(input.selected) && (shown === null || shown.has(input.selected)) ? input.selected : null;
  let notice: string | undefined;
  if (search?.refused !== undefined) notice = search.refused;
  else if (search !== undefined && search.text !== '') {
    const more = search.total > search.ids.length ? ` (the first ${search.ids.length.toLocaleString('en-US')} of ${search.total.toLocaleString('en-US')} were read)` : '';
    notice = `${plural(search.total, 'document')} matched${more}; ${plural(hits.length, 'match', 'matches')} drawn${isFiltering(input.selection) ? ' and not filtered out' : ''}.`;
  }
  return { visible, highlight: hits, selected, ...(notice === undefined ? {} : { notice }) };
}
