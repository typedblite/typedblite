import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { schemaGraph, schemaTree, type SchemaSnapshot, type SchemaTreeItem } from '../src/index.js';

/** A real `schema.get` answer (`fixtures/capture-schema.mjs`), so what is tested is what the host sends. */
const fixture = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'schema.json'), 'utf8')) as { snapshot: SchemaSnapshot; empty: SchemaSnapshot };
const { snapshot, empty } = fixture;

const edgeIds = (kind: string) =>
  schemaGraph(snapshot)
    .edges.filter((edge) => edge.kind === kind)
    .map((edge) => `${edge.source}>${edge.target}`)
    .sort();

describe('the schema graph', () => {
  it('has a node for each type, attribute and role, with its kind', () => {
    const kinds = Object.fromEntries(schemaGraph(snapshot).nodes.map((node) => [node.id, node.kind]));
    expect(kinds).toEqual({
      company: 'entity',
      employee: 'entity',
      person: 'entity',
      employment: 'relation',
      name: 'attribute',
      nick: 'attribute',
      since: 'attribute',
      'employment:employee': 'role',
      'employment:employer': 'role',
    });
  });

  it('draws exactly the declared edges, one per fact', () => {
    expect(edgeIds('sub')).toEqual(['employee>person', 'nick>name']);
    expect(edgeIds('owns')).toEqual(['company>name', 'employee>nick', 'employment>since', 'person>name']);
    expect(edgeIds('relates')).toEqual(['employment>employment:employee', 'employment>employment:employer']);
    expect(edgeIds('plays')).toEqual(['company>employment:employer', 'person>employment:employee']);
    expect(schemaGraph(snapshot).edges).toHaveLength(snapshot.parents.length + snapshot.owns.length + snapshot.roles.length + snapshot.plays.length);
  });

  it('draws no inherited edge: a subtype does not own, or play, what its parent does', () => {
    const edges = schemaGraph(snapshot).edges.map((edge) => edge.id);
    expect(edges).not.toContain('owns:employee>name');
    expect(edges).not.toContain('plays:employee>employment:employee');
    expect(edges.filter((id) => id.startsWith('owns:employee>'))).toEqual(['owns:employee>nick']);
  });

  it('names the value type of an attribute that declares one, and the annotations as written', () => {
    const nodes = Object.fromEntries(schemaGraph(snapshot).nodes.map((node) => [node.id, node]));
    expect(nodes['since']).toMatchObject({ valueType: 'integer' });
    expect(nodes['nick']?.valueType).toBeUndefined();
    expect(nodes['person']?.annotations).toEqual(['@abstract']);
    expect(schemaGraph(snapshot).edges.find((edge) => edge.id === 'owns:person>name')?.annotations).toEqual(['@key']);
  });

  it('gives every edge ends that are nodes, and every id once', () => {
    const { nodes, edges } = schemaGraph(snapshot);
    const ids = new Set(nodes.map((node) => node.id));
    for (const edge of edges) expect([ids.has(edge.source), ids.has(edge.target)], edge.id).toEqual([true, true]);
    expect(new Set(nodes.map((node) => node.id)).size).toBe(nodes.length);
    expect(new Set(edges.map((edge) => edge.id)).size).toBe(edges.length);
  });

  it('is empty for an empty schema', () => {
    expect(schemaGraph(empty)).toEqual({ nodes: [], edges: [] });
    expect(schemaTree(empty)).toEqual([]);
  });
});

const find = (items: readonly SchemaTreeItem[], label: string): SchemaTreeItem | undefined => {
  for (const item of items) {
    if (item.label === label) return item;
    const inside = find(item.children, label);
    if (inside !== undefined) return inside;
  }
  return undefined;
};

describe('the schema tree', () => {
  const tree = schemaTree(snapshot);

  it('groups entities, relations and attributes, and counts each', () => {
    expect(tree.map((group) => [group.label, group.description])).toEqual([['Entities', '3'], ['Relations', '1'], ['Attributes', '3']]);
  });

  it('nests a subtype under its parent, not beside it', () => {
    const entities = tree[0]!;
    expect(entities.children.map((child) => child.label)).toEqual(['company', 'person']);
    expect(find([entities], 'person')?.children.some((child) => child.kind === 'entity' && child.label === 'employee')).toBe(true);
    expect(find(tree[2]!.children, 'name')?.children.map((child) => child.label)).toEqual(['nick']);
  });

  it('lists under a type what it declares, and nothing it inherits', () => {
    const person = find(tree, 'person')!;
    expect(person.children.filter((child) => child.kind === 'owns').map((child) => `${child.label} ${child.description}`)).toEqual(['name string @key']);
    const employee = find(person.children, 'employee')!;
    expect(employee.children.map((child) => `${child.kind}:${child.label}`)).toEqual(['owns:nick']);
    const employment = find(tree, 'employment')!;
    expect(employment.children.map((child) => `${child.kind}:${child.label}`)).toEqual(['owns:since', 'role:employee', 'role:employer']);
    expect(find(tree, 'company')?.children.map((child) => `${child.kind}:${child.label}`)).toEqual(['owns:name', 'plays:employment:employer']);
  });

  it('gives every item an id that is its own, so a refresh can keep what was expanded', () => {
    const ids: string[] = [];
    const walk = (items: readonly SchemaTreeItem[]) => items.forEach((item) => (ids.push(item.id), walk(item.children)));
    walk(tree);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
