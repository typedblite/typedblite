import type { ResultsModel, ResultsView } from './results.js';
import type { SchemaGraph } from './schema.js';

/**
 * The messages the results panel (a webview) and the extension send each other. The panel renders what it is sent and asks for nothing
 * else, so it is proven through these messages and not its pixels (ADR-017 D7).
 */
export type ToPanel =
  | { readonly type: 'results'; readonly model: ResultsModel }
  | { readonly type: 'view'; readonly view: ResultsView };

export type FromPanel =
  | { readonly type: 'ready' }
  | { readonly type: 'view'; readonly view: ResultsView };

const VIEWS: readonly ResultsView[] = ['log', 'table', 'raw'];

/** Whether something the panel posted is one of its messages. A webview is outside the extension's trust, so this is checked. */
export function isFromPanel(message: unknown): message is FromPanel {
  if (typeof message !== 'object' || message === null) return false;
  const { type, view } = message as { type?: unknown; view?: unknown };
  if (type === 'ready') return true;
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
