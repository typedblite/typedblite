import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { Given, Then, When } from '@cucumber/cucumber';
import type { Actor } from '@cucumber/screenplay';
import type { IngestReport } from '@typedblite/doc-ingest-application';

import { attempt } from '../support/attempt.js';
import { ingestDocumentation, storedDocument } from '../support/doc-ingest.js';
import { edgesOf, nodesOf } from '../support/graph-store.js';
import type { StoresWorld } from '../support/world.js';

type Who = Actor<StoresWorld>;

const report = (world: StoresWorld): IngestReport => {
  assert.ok(world.refusal === undefined, `the ingest was refused: ${String(world.refusal)}`);
  return world.answer as IngestReport;
};

// --- The project -----------------------------------------------------------------------------------------------------------

Given('the project has the file {string} with:', function (this: StoresWorld, path: string, text: string) {
  this.writeProjectFile(path, `${text}\n`);
});
Given('the project has the file {string}', function (this: StoresWorld, path: string) {
  this.writeProjectFile(path, `# ${path}\n`);
});
When('the file {string} is removed from the project', function (this: StoresWorld, path: string) {
  rmSync(join(this.projectRoot, path));
});
When('the file {string} now says:', function (this: StoresWorld, path: string, text: string) {
  this.writeProjectFile(path, `${text}\n`);
});

// --- Ingest ----------------------------------------------------------------------------------------------------------------

const ingest = async function (this: StoresWorld, actor: Who, path: string) {
  await actor.attemptsTo(attempt(ingestDocumentation(path)));
};
When('{actor} ingests {string}', ingest);
Given('{actor} has ingested {string}', ingest);

Then('the ingest added {int}, updated {int} and left {int} unchanged', function (this: StoresWorld, added: number, updated: number, unchanged: number) {
  const { added: a, updated: u, unchanged: n } = report(this);
  assert.deepEqual({ added: a, updated: u, unchanged: n }, { added, updated, unchanged });
});
Then('the ingest read {int} file(s)', function (this: StoresWorld, files: number) {
  assert.equal(report(this).filesRead, files);
});
Then('the ingest retired {string}', function (this: StoresWorld, ids: string) {
  assert.deepEqual(report(this).retired.map((entry) => entry.documentId), ids.split(',').map((id) => id.trim()));
});
Then('the ingest retired nothing', function (this: StoresWorld) {
  assert.deepEqual(report(this).retired, []);
});
Then('the ingest counted {int} document(s) of kind {string}', function (this: StoresWorld, count: number, kind: string) {
  const row = report(this).byKind[kind as keyof IngestReport['byKind']];
  assert.equal((row?.added ?? 0) + (row?.updated ?? 0) + (row?.unchanged ?? 0), count);
});
Then('the ingest named {string} as excluded', function (this: StoresWorld, path: string) {
  assert.ok(report(this).excluded.some((entry) => entry.path === path), `expected ${path} among the exclusions`);
});
Then('the ingest could not store {string}', function (this: StoresWorld, path: string) {
  assert.ok(report(this).notIngested.some((entry) => entry.path === path), `expected ${path} among the files not ingested`);
});

// --- Problems are data -----------------------------------------------------------------------------------------------------

Then('the ingest reported malformed front matter in {string}', function (this: StoresWorld, path: string) {
  assert.deepEqual(report(this).problems.malformedFrontMatter.map((problem) => problem.file), [path]);
});
Then('the ingest reported an unknown kind in {string}', function (this: StoresWorld, path: string) {
  assert.deepEqual(report(this).problems.unknownKinds.map((problem) => problem.file), [path]);
});
Then('the ingest reported an unresolved link in {string} on line {int}', function (this: StoresWorld, path: string, line: number) {
  const found = report(this).problems.links.map((problem) => `${problem.file}:${problem.line}`);
  assert.deepEqual(found, [`${path}:${line}`]);
});
Then('the ingest reported no unresolved links', function (this: StoresWorld) {
  assert.deepEqual(report(this).problems.links, []);
});
Then('the ingest reported an ambiguous reference in {string}', function (this: StoresWorld, path: string) {
  assert.ok(
    report(this).problems.references.some((problem) => problem.type === 'ambiguous-reference' && problem.file === path),
    `expected an ambiguous reference in ${path}`,
  );
});

Then('the ingest reported an unresolved reference in {string}', function (this: StoresWorld, path: string) {
  assert.ok(
    report(this).problems.references.some((problem) => problem.type === 'unresolved-reference' && problem.file === path),
    `expected an unresolved reference in ${path}`,
  );
});

// --- What is stored --------------------------------------------------------------------------------------------------------

Then('the stored document {string} has the title {string}', async function (this: StoresWorld, id: string, title: string) {
  assert.equal((await this.observer.ask(storedDocument(id)))?.title, title);
});
Then('the stored document {string} has the kind {string}', async function (this: StoresWorld, id: string, kind: string) {
  assert.equal((await this.observer.ask(storedDocument(id)))?.kind, kind);
});
Then('the stored document {string} is at revision generation {int}', async function (this: StoresWorld, id: string, generation: number) {
  const revision = (await this.observer.ask(storedDocument(id)))?.revision;
  assert.equal(Number(/^(\d+)-/.exec(revision ?? '')?.[1]), generation);
});
Then('there is no stored document {string}', async function (this: StoresWorld, id: string) {
  assert.equal(await this.observer.ask(storedDocument(id)), undefined);
});

// --- The documentation graph (Phase 03) ------------------------------------------------------------------------------------

/** The graph an ingest of the project `acme` writes: `<namespace>:documentation` (ADR-016 D7). */
const GRAPH = 'acme:documentation';
const ids = (list: string) => list.split(',').map((id) => id.trim()).filter((id) => id !== '');

Then('the ingest added {int} node(s) and {int} edge(s)', function (this: StoresWorld, nodes: number, edges: number) {
  const { nodes: n, edges: e } = report(this);
  assert.deepEqual({ nodes: n.added, edges: e.added }, { nodes, edges });
});
Then('the ingest left {int} node(s) and {int} edge(s) unchanged', function (this: StoresWorld, nodes: number, edges: number) {
  const { nodes: n, edges: e } = report(this);
  assert.deepEqual({ nodes: n.unchanged, edges: e.unchanged }, { nodes, edges });
});
Then('the ingest wrote nothing to the graph', function (this: StoresWorld) {
  const { nodes: n, edges: e } = report(this);
  assert.deepEqual([n.added, n.updated, n.removed, e.added, e.removed], [0, 0, 0, 0, 0]);
});
Then('the documentation graph has the nodes {string}', async function (this: StoresWorld, list: string) {
  assert.deepEqual((await this.observer.ask(nodesOf(GRAPH))).map((node) => node.nodeId).sort(), ids(list).sort());
});
Then('the documentation graph has the edges {string}', async function (this: StoresWorld, list: string) {
  assert.deepEqual((await this.observer.ask(edgesOf(GRAPH))).map((edge) => edge.edgeId).sort(), ids(list).sort());
});
Then('the documentation graph has no edges', async function (this: StoresWorld) {
  assert.deepEqual(await this.observer.ask(edgesOf(GRAPH)), []);
});
Then('the edge {string} is labelled {string}', async function (this: StoresWorld, edgeId: string, label: string) {
  const edge = (await this.observer.ask(edgesOf(GRAPH))).find((candidate) => candidate.edgeId === edgeId);
  assert.ok(edge, `no edge ${edgeId} in the documentation graph`);
  assert.equal(edge.label, label);
});
Then('the node {string} is at the revision of its document', async function (this: StoresWorld, id: string) {
  const node = (await this.observer.ask(nodesOf(GRAPH))).find((candidate) => candidate.nodeId === id);
  assert.ok(node, `no node ${id} in the documentation graph`);
  assert.equal(node.revision, (await this.observer.ask(storedDocument(id)))?.revision);
});
Then('the node {string} carries the facet {string} with the value {string}', async function (this: StoresWorld, id: string, name: string, value: string) {
  const node = (await this.observer.ask(nodesOf(GRAPH))).find((candidate) => candidate.nodeId === id);
  assert.ok(node?.facets?.some((facet) => facet.name === name && facet.value === value), `${id} has no facet ${name}:${value}`);
});
