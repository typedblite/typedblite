import type { ModelNode } from './model.js';

/**
 * Filtering the drawn graph by the facets its nodes carry (ADR-018 D3). Pure.
 *
 * 🔴 **The explorer defines no facet names** (feature invariant 2): it offers the ones the nodes hold, in the store's own words. A name
 * it has never seen is offered like `kind` or `status`. A filter is computed here, over the nodes already read, so it needs no read.
 */

/** The values chosen for each facet name. A name with no values chosen does not filter. */
export type FilterSelection = Readonly<Record<string, readonly string[]>>;

export interface FacetValue {
  readonly value: string;
  /** How many drawn nodes carry it. */
  readonly count: number;
}
export interface FacetOption {
  readonly name: string;
  readonly values: readonly FacetValue[];
}

/** The most the extension will take in a selection from a webview, which is outside its trust. */
export const MAX_FACET_NAMES = 50;
export const MAX_FACET_VALUES = 500;
export const MAX_FACET_TEXT = 200;

/** Every facet name the nodes hold, with its values and how many nodes carry each, by name, the commonest value first. */
export function facetOptions(nodes: readonly Pick<ModelNode, 'facets'>[]): FacetOption[] {
  const byName = new Map<string, Map<string, number>>();
  for (const node of nodes) {
    // A node that repeats a facet (two tags) counts once for each distinct value, and a repeated pair once.
    for (const key of new Set(node.facets.map((facet) => JSON.stringify([facet.name, facet.value])))) {
      const [name, value] = JSON.parse(key) as [string, string];
      const values = byName.get(name) ?? new Map<string, number>();
      values.set(value, (values.get(value) ?? 0) + 1);
      byName.set(name, values);
    }
  }
  return [...byName]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, values]) => ({ name, values: [...values].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)) }));
}

/** The names with at least one value chosen: the ones that filter. */
const active = (selection: FilterSelection): [string, ReadonlySet<string>][] => Object.entries(selection).filter(([, values]) => values.length > 0).map(([name, values]) => [name, new Set(values)]);

/** Whether a selection filters at all. */
export const isFiltering = (selection: FilterSelection): boolean => active(selection).length > 0;

/** Whether a node's facets satisfy the selection: for each name chosen, the node holds one of the values chosen for it. */
export function matches(node: Pick<ModelNode, 'facets'>, selection: FilterSelection): boolean {
  return active(selection).every(([name, wanted]) => node.facets.some((facet) => facet.name === name && wanted.has(facet.value)));
}

/** The ids of the nodes the selection keeps, or `null` when it does not filter, so "everything" is not a list of everything. */
export function visibleIds(nodes: readonly Pick<ModelNode, 'id' | 'facets'>[], selection: FilterSelection): string[] | null {
  return isFiltering(selection) ? nodes.filter((node) => matches(node, selection)).map((node) => node.id) : null;
}

/** A selection from a webview, or nothing when it is not one: the shape and the size are checked, and only chosen values are kept. */
export function readSelection(value: unknown): FilterSelection | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const entries = Object.entries(value);
  if (entries.length > MAX_FACET_NAMES) return undefined;
  const selection: Record<string, string[]> = {};
  for (const [name, values] of entries) {
    if (name.length > MAX_FACET_TEXT || !Array.isArray(values) || values.length > MAX_FACET_VALUES) return undefined;
    if (!values.every((item) => typeof item === 'string' && item.length <= MAX_FACET_TEXT)) return undefined;
    if (values.length > 0) selection[name] = values as string[];
  }
  return selection;
}
