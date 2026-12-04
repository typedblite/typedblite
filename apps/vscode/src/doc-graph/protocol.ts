import type { Detail } from './detail.js';
import { readSelection, type FilterSelection } from './facets.js';
import type { Focus } from './focus.js';
import type { GraphModel } from './model.js';
import { MAX_SEARCH_TEXT } from './search.js';

/**
 * The messages the Doc-Graph panel (a webview) and the extension send each other. The panel draws what it is sent and asks for nothing
 * else, so it is proven through these messages and not its pixels (ADR-017 D7, which ADR-018 reuses).
 */
export type ToDocGraphPanel =
  | { readonly type: 'graph'; readonly model: GraphModel }
  /** What shows, what is highlighted and what is selected. The extension decides it (`focusOf`); the panel only applies it. */
  | { readonly type: 'focus'; readonly focus: Focus }
  /** One document in full, beside the graph; `null` closes it. */
  | { readonly type: 'detail'; readonly detail: Detail | null };

/** What the panel reports it drew, so the e2e asserts the picture and not only what was sent. Colours are the ones on screen. */
export interface Drawn {
  readonly nodes: number;
  readonly edges: number;
  /** Edges that are drawn with a label. */
  readonly labelledEdges: number;
  /** The fill of each node, by kind (`''` for the nodes with none). */
  readonly colors: Readonly<Record<string, string>>;
}

/** What the panel reports after it applied a focus: how many nodes show, how many are highlighted, and which is selected. */
export interface Focused {
  readonly visible: number;
  readonly highlighted: number;
  readonly selected: string | null;
}

export type FromDocGraphPanel =
  | { readonly type: 'ready' }
  | { readonly type: 'drawn'; readonly drawn: Drawn }
  | { readonly type: 'focused'; readonly focused: Focused }
  /** The facet filter changed. */
  | { readonly type: 'filter'; readonly selection: FilterSelection }
  /** The search box was submitted. */
  | { readonly type: 'search'; readonly text: string }
  /** A node was clicked (`null`: the background, which clears the selection). */
  | { readonly type: 'select'; readonly id: string | null }
  /** The Open file button of a document's detail. */
  | { readonly type: 'open'; readonly id: string }
  /** Another graph of the store was picked. */
  | { readonly type: 'choose'; readonly graphId: string };

/** The most a webview may claim to have drawn: a webview is outside the extension's trust, and this is only a report. */
const MAX_COUNT = 1_000_000;
const MAX_COLORS = 1000;
const MAX_TEXT = 200;

const count = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_COUNT;
const id = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT;

/** Whether something the panel posted is one of its messages. Every field is checked: the webview is outside the extension's trust. */
export function isFromDocGraphPanel(message: unknown): message is FromDocGraphPanel {
  if (typeof message !== 'object' || message === null) return false;
  const body = message as { type?: unknown; drawn?: unknown; focused?: unknown; selection?: unknown; text?: unknown; id?: unknown; graphId?: unknown };
  switch (body.type) {
    case 'ready':
      return true;
    case 'select':
      return body.id === null || id(body.id);
    case 'open':
      return id(body.id);
    case 'choose':
      return id(body.graphId);
    case 'search':
      return typeof body.text === 'string' && body.text.length <= MAX_SEARCH_TEXT;
    case 'filter':
      return readSelection(body.selection) !== undefined;
    case 'focused': {
      if (typeof body.focused !== 'object' || body.focused === null) return false;
      const { visible, highlighted, selected } = body.focused as { visible?: unknown; highlighted?: unknown; selected?: unknown };
      return count(visible) && count(highlighted) && (selected === null || id(selected));
    }
    case 'drawn': {
      if (typeof body.drawn !== 'object' || body.drawn === null) return false;
      const { nodes, edges, labelledEdges, colors } = body.drawn as { nodes?: unknown; edges?: unknown; labelledEdges?: unknown; colors?: unknown };
      if (!count(nodes) || !count(edges) || !count(labelledEdges) || labelledEdges > edges) return false;
      if (typeof colors !== 'object' || colors === null || Array.isArray(colors)) return false;
      const entries = Object.entries(colors);
      return entries.length <= MAX_COLORS && entries.every(([kind, color]) => kind.length <= MAX_TEXT && typeof color === 'string' && color.length <= MAX_TEXT);
    }
    default:
      return false;
  }
}
