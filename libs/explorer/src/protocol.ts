import { MAX_PNG_CHARACTERS } from './export.js';
import type { GraphFocus } from './answer-graph.js';
import type { ThingDetail } from './detail.js';
import type { ExpansionScope, ExpansionWhat } from './expansion.js';
import type { ResultsModel, ResultsView } from './results.js';
import type { SchemaGraph } from './schema.js';

/**
 * The messages the results panel (a webview) and the extension send each other. The panel renders what it is sent and asks for nothing
 * else, so it is proven through these messages and not its pixels (ADR-017 D7).
 */
export type ToPanel =
  | { readonly type: 'results'; readonly model: ResultsModel }
  | { readonly type: 'view'; readonly view: ResultsView }
  /** What the Graph highlights; `null` clears it. The extension decides it (`neighbourhood`, `searchGraph`), the panel only applies it. */
  | { readonly type: 'focus'; readonly focus: GraphFocus | null }
  /** One thing in full, shown beside the graph; `null` closes it. */
  | { readonly type: 'detail'; readonly detail: ThingDetail | null }
  /** Asks the Graph for its picture; the panel answers with a `png`. */
  | { readonly type: 'png.request' };

export type FromPanel =
  | { readonly type: 'ready' }
  | { readonly type: 'view'; readonly view: ResultsView }
  /** A node was clicked (`null`: the background, which clears the highlight). */
  | { readonly type: 'select'; readonly id: string | null }
  | { readonly type: 'search'; readonly text: string }
  /** Load from a node: its attributes, the relations it plays in, or a relation's players, for it or for every node of its type. */
  | { readonly type: 'expand'; readonly id: string; readonly what: ExpansionWhat; readonly scope: ExpansionScope }
  /** Open one thing's detail. */
  | { readonly type: 'detail'; readonly id: string }
  /** The Export… button was pressed. */
  | { readonly type: 'export' }
  /** The Graph's picture, as a data URL. Untrusted: `pngPayload` decides whether it is a PNG. */
  | { readonly type: 'png'; readonly dataUrl: string };

export const EXPANSION_WHATS: readonly ExpansionWhat[] = ['attributes', 'relations', 'links'];
export const EXPANSION_SCOPES: readonly ExpansionScope[] = ['node', 'type'];

/** The longest search text accepted: a webview is outside the extension's trust. */
export const MAX_SEARCH_LENGTH = 200;

const VIEWS: readonly ResultsView[] = ['log', 'table', 'graph', 'raw'];

/** Whether something the panel posted is one of its messages. A webview is outside the extension's trust, so this is checked. */
export function isFromPanel(message: unknown): message is FromPanel {
  if (typeof message !== 'object' || message === null) return false;
  const { type, view, id, text, what, scope } = message as { type?: unknown; view?: unknown; id?: unknown; text?: unknown; what?: unknown; scope?: unknown };
  if (type === 'ready' || type === 'export') return true;
  if (type === 'png') return typeof (message as { dataUrl?: unknown }).dataUrl === 'string' && (message as { dataUrl: string }).dataUrl.length <= MAX_PNG_CHARACTERS;
  if (type === 'select') return id === null || (typeof id === 'string' && id.length <= MAX_SEARCH_LENGTH);
  if (type === 'detail') return typeof id === 'string' && id.length <= MAX_SEARCH_LENGTH;
  if (type === 'expand') {
    return (
      typeof id === 'string' &&
      id.length <= MAX_SEARCH_LENGTH &&
      typeof what === 'string' &&
      (EXPANSION_WHATS as readonly string[]).includes(what) &&
      typeof scope === 'string' &&
      (EXPANSION_SCOPES as readonly string[]).includes(scope)
    );
  }
  if (type === 'search') return typeof text === 'string' && text.length <= MAX_SEARCH_LENGTH;
  return type === 'view' && typeof view === 'string' && (VIEWS as readonly string[]).includes(view);
}

/**
 * The schema graph panel's messages. It is sent the graph and draws it; the only thing it says is that it is ready for one, so the
 * extension need not guess when the webview's script has started.
 */
export type ToSchemaPanel = { readonly type: 'schema'; readonly graph: SchemaGraph; readonly stale: boolean };
export type FromSchemaPanel = { readonly type: 'ready' };

export function isFromSchemaPanel(message: unknown): message is FromSchemaPanel {
  return typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'ready';
}
