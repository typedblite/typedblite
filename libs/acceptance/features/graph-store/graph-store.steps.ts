import assert from 'node:assert/strict';

import { Then, When, type DataTable } from '@cucumber/cucumber';
import type { Actor } from '@cucumber/screenplay';
import type { Graph, GraphEdgePage, GraphListResult, GraphNode, GraphNodePage, NodeFacet } from '@typedblite/graph-store-domain';

import { attempt } from '../support/attempt.js';
import { addNode, connectNodes, createGraph, deleteEdge, deleteNode, edgePageOf, edgesOf, graphListFor, graphWithId, nodePageOf, nodesOf, updateNode } from '../support/graph-store.js';
import type { StoresWorld } from '../support/world.js';

type Who = Actor<StoresWorld>;

/** Every step has a "has …" twin for `Given`: the same action in the past tense, so a scenario reads in order. */
const both = (action: string, hasAction: string, rest: string, body: (this: StoresWorld, actor: Who, ...args: never[]) => unknown) => {
  When(`{actor} ${action} ${rest}`, body as never);
  When(`{actor} ${hasAction} ${rest}`, body as never);
};

const sorted = <T extends object>(rows: readonly T[], key: keyof T): T[] => [...rows].sort((a, b) => String(a[key]).localeCompare(String(b[key])));

both('creates', 'has created', 'the graph {string} named {string}', async function (actor: Who, graphId: string, graphName: string) {
  await actor.attemptsTo(attempt(createGraph({ graphId, graphName })));
});

both('adds', 'has added', 'the node {string} labelled {string} to the graph {string}', async function (actor: Who, nodeId: string, label: string, graphId: string) {
  await actor.attemptsTo(attempt(addNode({ nodeId, graphId, label })));
});

both('connects', 'has connected', '{string} to {string} as the edge {string}', async function (actor: Who, sourceNodeId: string, targetNodeId: string, edgeId: string) {
  await actor.attemptsTo(attempt(connectNodes({ edgeId, sourceNodeId, targetNodeId })));
});

both('deletes', 'has deleted', 'the node {string}', async function (actor: Who, nodeId: string) {
  await actor.attemptsTo(attempt(deleteNode(nodeId)));
});

const facetsOf = (table: DataTable): NodeFacet[] => table.hashes().map(({ name, value }) => ({ name: name as string, value: value as string }));
const nodeIn = async (world: StoresWorld, graphId: string, nodeId: string): Promise<GraphNode> => {
  const node = (await world.observer.ask(nodesOf(graphId))).find((candidate) => candidate.nodeId === nodeId);
  assert.ok(node, `no node ${nodeId} in the graph ${graphId}`);
  return node;
};

// --- Node facets and revision, edge labels --------------------------------------------------------------------------------

both('adds', 'has added', 'the node {string} labelled {string} to the graph {string} with the revision {string}', async function (actor: Who, nodeId: string, label: string, graphId: string, revision: string) {
  await actor.attemptsTo(attempt(addNode({ nodeId, graphId, label, revision })));
});

both('adds', 'has added', 'the node {string} labelled {string} to the graph {string} with the facets:', async function (actor: Who, nodeId: string, label: string, graphId: string, table: DataTable) {
  await actor.attemptsTo(attempt(addNode({ nodeId, graphId, label, facets: facetsOf(table) })));
});

both('connects', 'has connected', '{string} to {string} as the edge {string} labelled {string}', async function (actor: Who, sourceNodeId: string, targetNodeId: string, edgeId: string, label: string) {
  await actor.attemptsTo(attempt(connectNodes({ edgeId, sourceNodeId, targetNodeId, label })));
});

Then('the node {string} of the graph {string} has the revision {string}', async function (this: StoresWorld, nodeId: string, graphId: string, revision: string) {
  assert.equal((await nodeIn(this, graphId, nodeId)).revision, revision);
});

Then('the node {string} of the graph {string} has no revision and no facets', async function (this: StoresWorld, nodeId: string, graphId: string) {
  const node = await nodeIn(this, graphId, nodeId);
  assert.equal(node.revision, undefined);
  assert.equal(node.facets, undefined);
});

Then('the node {string} of the graph {string} has the facets:', async function (this: StoresWorld, nodeId: string, graphId: string, table: DataTable) {
  assert.deepEqual(sorted((await nodeIn(this, graphId, nodeId)).facets ?? [], 'name'), sorted(facetsOf(table), 'name'));
});

Then('the node {string} of the graph {string} is labelled {string}', async function (this: StoresWorld, nodeId: string, graphId: string, label: string) {
  assert.equal((await nodeIn(this, graphId, nodeId)).label, label);
});

Then('the edge {string} of the graph {string} is labelled {string}', async function (this: StoresWorld, edgeId: string, graphId: string, label: string) {
  const edge = (await this.observer.ask(edgesOf(graphId))).find((candidate) => candidate.edgeId === edgeId);
  assert.ok(edge, `no edge ${edgeId} in the graph ${graphId}`);
  assert.equal(edge.label, label);
});

Then('the edge {string} of the graph {string} has no label', async function (this: StoresWorld, edgeId: string, graphId: string) {
  const edge = (await this.observer.ask(edgesOf(graphId))).find((candidate) => candidate.edgeId === edgeId);
  assert.ok(edge, `no edge ${edgeId} in the graph ${graphId}`);
  assert.equal(edge.label, undefined);
});

// --- Update a node, delete an edge, list the graphs -----------------------------------------------------------------------

both('updates', 'has updated', 'the node {string} of the graph {string} to the label {string}', async function (actor: Who, nodeId: string, graphId: string, label: string) {
  await actor.attemptsTo(attempt(updateNode({ nodeId, graphId, label })));
});

both('updates', 'has updated', 'the node {string} of the graph {string} to the label {string} with the revision {string}', async function (actor: Who, nodeId: string, graphId: string, label: string, revision: string) {
  await actor.attemptsTo(attempt(updateNode({ nodeId, graphId, label, revision })));
});

both('updates', 'has updated', 'the node {string} of the graph {string} to the label {string} with the facets:', async function (actor: Who, nodeId: string, graphId: string, label: string, table: DataTable) {
  await actor.attemptsTo(attempt(updateNode({ nodeId, graphId, label, facets: facetsOf(table) })));
});

both('deletes', 'has deleted', 'the edge {string}', async function (actor: Who, edgeId: string) {
  await actor.attemptsTo(attempt(deleteEdge(edgeId)));
});

When('{actor} lists the graphs', async function (actor: Who) {
  await actor.attemptsTo(attempt(graphListFor({})));
});

When('{actor} lists the graphs with a limit of {int} and an offset of {int}', async function (actor: Who, limit: number, offset: number) {
  await actor.attemptsTo(attempt(graphListFor({ limit, offset })));
});

const graphsListed = (world: StoresWorld): GraphListResult => world.answer as GraphListResult;

Then('the graph listing shows, in order: {string}', function (this: StoresWorld, ids: string) {
  assert.ok(this.refusal === undefined, `the listing was refused: ${String(this.refusal)}`);
  assert.deepEqual(
    graphsListed(this).graphs.map((graph) => graph.graphId),
    ids.split(',').map((id) => id.trim()),
  );
});

Then('the graph listing matched {int} graph(s) in all', function (this: StoresWorld, total: number) {
  assert.equal(graphsListed(this).total, total);
});

When('{actor} lists the nodes of the graph {string} with a limit of {int} and an offset of {int}', async function (actor: Who, graphId: string, limit: number, offset: number) {
  await actor.attemptsTo(attempt(nodePageOf(graphId, { limit, offset })));
});

When('{actor} lists the nodes of the graph {string} with a limit of {int}', async function (actor: Who, graphId: string, limit: number) {
  await actor.attemptsTo(attempt(nodePageOf(graphId, { limit })));
});

When('{actor} lists the edges of the graph {string} with a limit of {int} and an offset of {int}', async function (actor: Who, graphId: string, limit: number, offset: number) {
  await actor.attemptsTo(attempt(edgePageOf(graphId, { limit, offset })));
});

When('{actor} lists the edges of the graph {string} with a limit of {int}', async function (actor: Who, graphId: string, limit: number) {
  await actor.attemptsTo(attempt(edgePageOf(graphId, { limit })));
});

Then('the node listing shows, in order: {string}', function (this: StoresWorld, ids: string) {
  assert.ok(this.refusal === undefined, `the listing was refused: ${String(this.refusal)}`);
  assert.deepEqual(
    (this.answer as GraphNodePage).nodes.map((node) => node.nodeId),
    ids === '' ? [] : ids.split(',').map((id) => id.trim()),
  );
});

Then('the node listing matched {int} node(s) in all', function (this: StoresWorld, total: number) {
  assert.equal((this.answer as GraphNodePage).total, total);
});

Then('the edge listing shows, in order: {string}', function (this: StoresWorld, ids: string) {
  assert.ok(this.refusal === undefined, `the listing was refused: ${String(this.refusal)}`);
  assert.deepEqual(
    (this.answer as GraphEdgePage).edges.map((edge) => edge.edgeId),
    ids === '' ? [] : ids.split(',').map((id) => id.trim()),
  );
});

Then('the edge listing matched {int} edge(s) in all', function (this: StoresWorld, total: number) {
  assert.equal((this.answer as GraphEdgePage).total, total);
});

Then('the graph {string} is named {string}', async function (this: StoresWorld, graphId: string, name: string) {
  const graph: Graph | undefined = await this.observer.ask(graphWithId(graphId));
  assert.equal(graph?.graphName, name);
});

Then('there is no graph {string}', async function (this: StoresWorld, graphId: string) {
  assert.equal(await this.observer.ask(graphWithId(graphId)), undefined);
});

Then('the graph {string} has the nodes:', async function (this: StoresWorld, graphId: string, table: DataTable) {
  const nodes = await this.observer.ask(nodesOf(graphId));
  assert.deepEqual(
    sorted(nodes, 'nodeId').map(({ nodeId, label }) => ({ nodeId, label })),
    sorted(table.hashes(), 'nodeId'),
  );
});

Then('the graph {string} has no nodes', async function (this: StoresWorld, graphId: string) {
  assert.deepEqual(await this.observer.ask(nodesOf(graphId)), []);
});

Then('the graph {string} has the edges:', async function (this: StoresWorld, graphId: string, table: DataTable) {
  const edges = await this.observer.ask(edgesOf(graphId));
  assert.deepEqual(
    sorted(edges, 'edgeId').map(({ edgeId, sourceNodeId, targetNodeId }) => ({ edgeId, sourceNodeId, targetNodeId })),
    sorted(table.hashes(), 'edgeId'),
  );
});

Then('the graph {string} has no edges', async function (this: StoresWorld, graphId: string) {
  assert.deepEqual(await this.observer.ask(edgesOf(graphId)), []);
});
