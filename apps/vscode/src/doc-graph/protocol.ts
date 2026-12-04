import type { GraphModel } from './model.js';

/**
 * The messages the Doc-Graph panel (a webview) and the extension send each other. The panel draws what it is sent and asks for nothing
 * else, so it is proven through these messages and not its pixels (ADR-017 D7, which ADR-018 reuses).
 */
export type ToDocGraphPanel = { readonly type: 'graph'; readonly model: GraphModel };

/** What the panel reports it drew, so the e2e asserts the picture and not only what was sent. Colours are the ones on screen. */
export interface Drawn {
  readonly nodes: number;
  readonly edges: number;
  /** Edges that are drawn with a label. */
  readonly labelledEdges: number;
  /** The fill of each node, by kind (`''` for the nodes with none). */
  readonly colors: Readonly<Record<string, string>>;
}

export type FromDocGraphPanel = { readonly type: 'ready' } | { readonly type: 'drawn'; readonly drawn: Drawn };

/** The most a webview may claim to have drawn: a webview is outside the extension's trust, and this is only a report. */
const MAX_COUNT = 1_000_000;
const MAX_COLORS = 1000;
const MAX_TEXT = 200;

const count = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_COUNT;

/** Whether something the panel posted is one of its messages. */
export function isFromDocGraphPanel(message: unknown): message is FromDocGraphPanel {
  if (typeof message !== 'object' || message === null) return false;
  const { type, drawn } = message as { type?: unknown; drawn?: unknown };
  if (type === 'ready') return true;
  if (type !== 'drawn' || typeof drawn !== 'object' || drawn === null) return false;
  const { nodes, edges, labelledEdges, colors } = drawn as { nodes?: unknown; edges?: unknown; labelledEdges?: unknown; colors?: unknown };
  if (!count(nodes) || !count(edges) || !count(labelledEdges) || labelledEdges > edges) return false;
  if (typeof colors !== 'object' || colors === null || Array.isArray(colors)) return false;
  const entries = Object.entries(colors);
  return entries.length <= MAX_COLORS && entries.every(([kind, color]) => kind.length <= MAX_TEXT && typeof color === 'string' && color.length <= MAX_TEXT);
}
