import type { ResultsModel, ResultsView } from './results.js';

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
