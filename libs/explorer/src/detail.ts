import type { AnswerNode } from './answer-graph.js';
import type { Cell, CellRow } from './host-types.js';

/** One thing in full, as the panel's detail view shows it. */
export interface ThingDetail {
  readonly kind: 'entity' | 'relation';
  readonly type: string;
  readonly iid: string;
  /** What it owns, in the order the host answered. */
  readonly attributes: readonly { readonly type: string; readonly value: string }[];
  /** The relations it plays in, with the role it plays. */
  readonly playsIn: readonly { readonly relation: string; readonly iid: string; readonly role: string }[];
  /** A relation's players, with the role each plays. Empty for an entity. */
  readonly players: readonly { readonly type: string; readonly iid: string; readonly role: string }[];
  /** The detail asked for this many of each and more exist: it lists the first ones. */
  readonly truncated: boolean;
}

/** What the three queries answered for one thing (`expansionQuery` with scope `node`), as the host's rows. */
export interface DetailAnswers {
  readonly attributes: readonly CellRow[];
  readonly relations: readonly CellRow[];
  readonly links: readonly CellRow[];
  readonly truncated: boolean;
}

const roleName = (label: string): string => label.slice(label.lastIndexOf(':') + 1);
type Thing = Extract<Cell, { kind: 'entity' | 'relation' }>;

export function detailOf(node: AnswerNode, answers: DetailAnswers): ThingDetail {
  const own = (cell: Cell): boolean => (cell.kind === 'entity' || cell.kind === 'relation') && cell.iid === node.iid;
  const attributes = answers.attributes.flatMap((row) => Object.values(row).filter((cell): cell is Extract<Cell, { kind: 'attribute' }> => cell.kind === 'attribute').map((cell) => ({ type: cell.type, value: cell.value })));
  const playsIn = answers.relations.flatMap((row) => {
    const cells = Object.values(row);
    const relation = cells.find((cell): cell is Thing => cell.kind === 'relation' && !own(cell));
    const role = cells.find((cell) => cell.kind === 'type');
    return relation === undefined || role?.kind !== 'type' ? [] : [{ relation: relation.type, iid: relation.iid, role: roleName(role.label) }];
  });
  const players = answers.links.flatMap((row) => {
    const cells = Object.values(row);
    const player = cells.find((cell): cell is Thing => (cell.kind === 'entity' || cell.kind === 'relation') && !own(cell));
    const role = cells.find((cell) => cell.kind === 'type');
    return player === undefined || role?.kind !== 'type' ? [] : [{ type: player.type, iid: player.iid, role: roleName(role.label) }];
  });
  return { kind: node.kind as 'entity' | 'relation', type: node.type, iid: node.iid ?? '', attributes, playsIn, players, truncated: answers.truncated };
}
