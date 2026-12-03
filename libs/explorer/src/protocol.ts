import type { GraphFocus } from './answer-graph.js';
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
  | { readonly type: 'focus'; readonly focus: GraphFocus | null };

export type FromPanel =
  | { readonly type: 'ready' }
  | { readonly type: 'view'; readonly view: ResultsView }
  /** A node was clicked (`null`: the background, which clears the highlight). */
  | { readonly type: 'select'; readonly id: string | null }
  | { readonly type: 'search'; readonly text: string };

/** The longest search text accepted: a webview is outside the extension's trust. */
export const MAX_SEARCH_LENGTH = 200;

const VIEWS: readonly ResultsView[] = ['log', 'table', 'graph', 'raw'];

/** Whether something the panel posted is one of its messages. A webview is outside the extension's trust, so this is checked. */
export function isFromPanel(message: unknown): message is FromPanel {
  if (typeof message !== 'object' || message === null) return false;
  const { type, view, id, text } = message as { type?: unknown; view?: unknown; id?: unknown; text?: unknown };
  if (type === 'ready') return true;
  if (type === 'select') return id === null || (typeof id === 'string' && id.length <= MAX_SEARCH_LENGTH);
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
