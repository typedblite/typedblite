import { describe, expect, it } from 'vitest';

import { detailOf, renderDetail, type AnswerNode, type CellRow } from '../src/index.js';

const thing = (kind: 'entity' | 'relation', type: string, iid: string) => ({ kind, type, iid }) as const;
const role = (label: string) => ({ kind: 'type', label }) as const;
const person: AnswerNode = { id: '0x1', kind: 'entity', type: 'person', label: 'person', iid: '0x1' };
const job: AnswerNode = { id: '0x3', kind: 'relation', type: 'employment', label: 'employment', iid: '0x3' };

describe('the detail of a thing', () => {
  it('lists its attributes, and the relations it plays in with its role', () => {
    const attributes: CellRow[] = [{ x: thing('entity', 'person', '0x1'), a: { kind: 'attribute', type: 'name', value: 'Ada' } }, { x: thing('entity', 'person', '0x1'), a: { kind: 'attribute', type: 'nick', value: 'A' } }];
    const relations: CellRow[] = [{ x: thing('entity', 'person', '0x1'), r: thing('relation', 'employment', '0x3'), role: role('employment:employee') }];
    const detail = detailOf(person, { attributes, relations, links: [], truncated: false });
    expect(detail).toEqual({
      kind: 'entity',
      type: 'person',
      iid: '0x1',
      attributes: [{ type: 'name', value: 'Ada' }, { type: 'nick', value: 'A' }],
      playsIn: [{ relation: 'employment', iid: '0x3', role: 'employee' }],
      players: [],
      truncated: false,
    });
  });

  it('lists a relation’s players with the role each plays, and not the relation itself', () => {
    const links: CellRow[] = [
      { r: thing('relation', 'employment', '0x3'), role: role('employment:employee'), p: thing('entity', 'person', '0x1') },
      { r: thing('relation', 'employment', '0x3'), role: role('employment:employer'), p: thing('entity', 'company', '0x2') },
    ];
    const detail = detailOf(job, { attributes: [], relations: [], links, truncated: true });
    expect(detail.players).toEqual([{ type: 'person', iid: '0x1', role: 'employee' }, { type: 'company', iid: '0x2', role: 'employer' }]);
    expect(detail.truncated).toBe(true);
  });

  it('is empty for a thing that owns nothing and plays nowhere', () => {
    expect(detailOf(person, { attributes: [], relations: [], links: [], truncated: false })).toMatchObject({ attributes: [], playsIn: [], players: [] });
  });
});

describe('rendering a detail', () => {
  const detail = detailOf(job, {
    attributes: [{ x: thing('relation', 'employment', '0x3'), a: { kind: 'attribute', type: 'since', value: '2020' } }],
    relations: [],
    links: [{ r: thing('relation', 'employment', '0x3'), role: role('employment:employee'), p: thing('entity', 'person', '0x1') }],
    truncated: true,
  });

  it('shows what it is, what it owns, where it plays and its players, and says when more exist', () => {
    const html = renderDetail(detail);
    expect(html).toContain('<h3>employment</h3>');
    expect(html).toContain('relation 0x3');
    expect(html).toContain('<li>since: 2020</li>');
    expect(html).toContain('Plays in no relation.');
    expect(html).toContain('<li>employee: person 0x1</li>');
    expect(html).toContain('More exist than are listed');
  });

  it('shows no players section for an entity', () => {
    expect(renderDetail(detailOf(person, { attributes: [], relations: [], links: [], truncated: false }))).not.toContain('Players');
  });

  it('never lets a value from a store become markup', () => {
    const hostile = '<img src=x onerror="alert(1)">';
    const html = renderDetail({ kind: 'entity', type: hostile, iid: hostile, attributes: [{ type: hostile, value: hostile }], playsIn: [{ relation: hostile, iid: hostile, role: hostile }], players: [], truncated: false });
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});
