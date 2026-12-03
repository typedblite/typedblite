import assert from 'node:assert/strict';

import { Then, When, type DataTable } from '@cucumber/cucumber';
import type { Actor } from '@cucumber/screenplay';
import type { Graph } from '@typedblite/graph-store-domain';

import { attempt } from '../support/attempt.js';
import { addNode, connectNodes, createGraph, deleteNode, edgesOf, graphWithId, nodesOf } from '../support/graph-store.js';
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
