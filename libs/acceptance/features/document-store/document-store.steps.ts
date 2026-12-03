import assert from 'node:assert/strict';

import { Then, When, type DataTable } from '@cucumber/cucumber';
import type { Actor } from '@cucumber/screenplay';
import type { DocumentFacet, DocumentKind, DocumentListResult, DocumentSearchResult, DocumentUpdateOutcome, CompactionOutcome, RevisedDocument } from '@typedblite/document-store-domain';
import { namespacedId } from '@typedblite/document-store-domain';

import { attempt } from '../support/attempt.js';
import {
  addDocument,
  compactDocuments,
  documentListFor,
  documentOf,
  documentWithId,
  removeDocument,
  searchResultFor,
  updateDocument,
} from '../support/document-store.js';
import type { StoresWorld } from '../support/world.js';

type Who = Actor<StoresWorld>;

/** Every step below has a "has …" twin for `Given`: the same action, in the past tense, so a scenario reads in order. */
const both = (action: string, hasAction: string, rest: string, body: (this: StoresWorld, actor: Who, ...args: never[]) => unknown) => {
  When(`{actor} ${action} ${rest}`, body as never);
  When(`{actor} ${hasAction} ${rest}`, body as never);
};

const facetsOf = (table: DataTable): DocumentFacet[] => table.hashes().map((row) => ({ name: row['name'] as string, value: row['value'] as string }));
const read = (world: StoresWorld, id: string): Promise<RevisedDocument | undefined> => world.observer.ask(documentWithId(id));

// --- Add -------------------------------------------------------------------------------------------------------------------

both('adds', 'has added', 'the document {string}', async function (actor: Who, id: string) {
  await actor.attemptsTo(attempt(addDocument({ id })));
});
both('adds', 'has added', 'the document {string} titled {string}', async function (actor: Who, id: string, title: string) {
  await actor.attemptsTo(attempt(addDocument({ id, title })));
});
both('adds', 'has added', 'the document {string} titled {string} of kind {string}', async function (actor: Who, id: string, title: string, kind: string) {
  await actor.attemptsTo(attempt(addDocument({ id, title, kind: kind as DocumentKind })));
});
both('adds', 'has added', 'the document {string} titled {string} with the body {string}', async function (actor: Who, id: string, title: string, body: string) {
  await actor.attemptsTo(attempt(addDocument({ id, title, body })));
});
both('adds', 'has added', 'the document {string} titled {string} of kind {string} with the body {string}', async function (actor: Who, id: string, title: string, kind: string, body: string) {
  await actor.attemptsTo(attempt(addDocument({ id, title, kind: kind as DocumentKind, body })));
});
both('adds', 'has added', 'the document {string} titled {string} of kind {string} with the facets:', async function (actor: Who, id: string, title: string, kind: string, table: DataTable) {
  await actor.attemptsTo(attempt(addDocument({ id, title, kind: kind as DocumentKind, facets: facetsOf(table) })));
});
both('adds', 'has added', 'the document {string} with the facets:', async function (actor: Who, id: string, table: DataTable) {
  await actor.attemptsTo(attempt(addDocument({ id, facets: facetsOf(table) })));
});
both('adds', 'has added', 'the document {string} with the tag {string}', async function (actor: Who, id: string, tag: string) {
  await actor.attemptsTo(attempt(addDocument({ id, tags: [tag] })));
});

When('{actor} adds a document whose id is {string} with no namespace', async function (this: StoresWorld, actor: Who, id: string) {
  await actor.attemptsTo(attempt(addDocument({ ...documentOf({ id }), documentId: id })));
});

// --- Get -------------------------------------------------------------------------------------------------------------------

Then('the document {string} has the title {string}', async function (this: StoresWorld, id: string, title: string) {
  assert.equal((await read(this, id))?.title, title);
});
Then('the document {string} has the kind {string}', async function (this: StoresWorld, id: string, kind: string) {
  assert.equal((await read(this, id))?.kind, kind);
});
Then('the document {string} has the path {string}', async function (this: StoresWorld, id: string, path: string) {
  assert.equal((await read(this, id))?.path, path);
});
Then('the document {string} has the body {string}', async function (this: StoresWorld, id: string, body: string) {
  assert.equal((await read(this, id))?.body, body);
});
Then('the document {string} has the facet {string} with the value {string}', async function (this: StoresWorld, id: string, name: string, value: string) {
  assert.deepEqual(
    (await read(this, id))?.facets.filter((facet) => facet.name === name),
    [{ name, value }],
  );
});
Then('the document {string} has the tag {string}', async function (this: StoresWorld, id: string, tag: string) {
  assert.ok((await read(this, id))?.tags.includes(tag), `expected the tag "${tag}"`);
});
Then('there is no document {string}', async function (this: StoresWorld, id: string) {
  assert.equal(await read(this, id), undefined);
});

// --- Refusals (shared with the graph store's steps) ------------------------------------------------------------------------

Then('the store refuses it', function (this: StoresWorld) {
  assert.ok(this.refusal instanceof Error, 'expected the store to refuse, but it accepted');
});
Then('the store refuses it, saying {string}', function (this: StoresWorld, words: string) {
  assert.ok(this.refusal instanceof Error, 'expected the store to refuse, but it accepted');
  assert.match(this.refusal.message, new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

// --- Update ----------------------------------------------------------------------------------------------------------------

both('updates', 'has updated', 'the document {string} to the title {string}', async function (actor: Who, id: string, title: string) {
  await actor.attemptsTo(attempt(updateDocument({ id, title })));
});
both('updates', 'has updated', 'the document {string} to the body {string}', async function (actor: Who, id: string, body: string) {
  await actor.attemptsTo(attempt(updateDocument({ id, body })));
});
both('updates', 'has updated', 'the document {string} to the kind {string}', async function (actor: Who, id: string, kind: string) {
  await actor.attemptsTo(attempt(updateDocument({ id, kind: kind as DocumentKind })));
});
both('updates', 'has updated', 'the document {string} to have the facets:', async function (actor: Who, id: string, table: DataTable) {
  await actor.attemptsTo(attempt(updateDocument({ id, facets: facetsOf(table) })));
});
both('updates', 'has updated', 'the document {string} to have the tag {string}', async function (actor: Who, id: string, tag: string) {
  await actor.attemptsTo(attempt(updateDocument({ id, tags: [tag] })));
});
When('{actor} updates the document {string} to its own content again', async function (actor: Who, id: string) {
  await actor.attemptsTo(attempt(updateDocument({ id })));
});
When('{actor} updates the document {string} supplying the revision {string}', async function (actor: Who, id: string, revision: string) {
  await actor.attemptsTo(attempt(updateDocument({ ...documentOf({ id }), revision } as never)));
});

const generationOf = (revision: string | undefined): number => Number(/^(\d+)-[0-9a-f]{32}$/.exec(revision ?? '')?.[1]);

Then('the update changed the document', function (this: StoresWorld) {
  assert.ok(this.refusal === undefined, `the update was refused: ${String(this.refusal)}`);
  assert.equal((this.answer as DocumentUpdateOutcome).changed, true);
});
Then('the update changed nothing', function (this: StoresWorld) {
  assert.ok(this.refusal === undefined, `the update was refused: ${String(this.refusal)}`);
  assert.equal((this.answer as DocumentUpdateOutcome).changed, false);
});
Then('the document {string} is at revision generation {int}', async function (this: StoresWorld, id: string, generation: number) {
  assert.equal(generationOf((await read(this, id))?.revision), generation);
});
Then('the update reports the revision the document now has', async function (this: StoresWorld) {
  const outcome = this.answer as DocumentUpdateOutcome;
  assert.ok(outcome.revision, 'the update reported no revision');
});

// --- List ------------------------------------------------------------------------------------------------------------------

const list = (criteria: Parameters<typeof documentListFor>[0]) =>
  async function (actor: Who) {
    await actor.attemptsTo(attempt(documentListFor(criteria)));
  };

When('{actor} lists the documents', async function (actor: Who) {
  await list({}).call(this, actor);
});
When('{actor} lists the documents with a limit of {int} and an offset of {int}', async function (actor: Who, limit: number, offset: number) {
  await list({ limit, offset }).call(this, actor);
});
When('{actor} lists the documents of kind {string}', async function (actor: Who, kind: string) {
  await list({ kind: kind as DocumentKind }).call(this, actor);
});
When('{actor} lists the documents under the path {string}', async function (actor: Who, pathPrefix: string) {
  await list({ pathPrefix }).call(this, actor);
});
When('{actor} lists the documents with a limit of {int}', async function (actor: Who, limit: number) {
  await list({ limit }).call(this, actor);
});

const listed = (world: StoresWorld): DocumentListResult => world.answer as DocumentListResult;

Then('the listing shows, in order: {string}', function (this: StoresWorld, ids: string) {
  assert.ok(this.refusal === undefined, `the listing was refused: ${String(this.refusal)}`);
  assert.deepEqual(
    listed(this).documents.map((entry) => entry.documentId),
    ids === '' ? [] : ids.split(',').map((id) => namespacedId(id.trim())),
  );
});
Then('the listing matched {int} document(s) in all', function (this: StoresWorld, total: number) {
  assert.equal(listed(this).total, total);
});
Then('the listing entry {string} carries no body', function (this: StoresWorld, id: string) {
  const entry = listed(this).documents.find((candidate) => candidate.documentId === namespacedId(id));
  assert.ok(entry, `no listing entry for ${id}`);
  assert.equal('body' in entry, false);
});
Then('the listing entry {string} carries its title {string}, kind {string} and path {string}', function (this: StoresWorld, id: string, title: string, kind: string, path: string) {
  const entry = listed(this).documents.find((candidate) => candidate.documentId === namespacedId(id));
  assert.deepEqual({ title: entry?.title, kind: entry?.kind, path: entry?.path }, { title, kind, path });
});
Then('the listing entry {string} carries the facet {string} with the value {string}', function (this: StoresWorld, id: string, name: string, value: string) {
  const entry = listed(this).documents.find((candidate) => candidate.documentId === namespacedId(id));
  assert.deepEqual(entry?.facets, [{ name, value }]);
});
Then('the listing entry {string} is at revision generation {int}', function (this: StoresWorld, id: string, generation: number) {
  const entry = listed(this).documents.find((candidate) => candidate.documentId === namespacedId(id));
  assert.equal(generationOf(entry?.revision), generation);
});

// --- Remove ----------------------------------------------------------------------------------------------------------------

both('removes', 'has removed', 'the document {string}', async function (actor: Who, id: string) {
  await actor.attemptsTo(attempt(removeDocument(id)));
});

// --- Search ----------------------------------------------------------------------------------------------------------------

const search = (criteria: Parameters<typeof searchResultFor>[0]) =>
  async function (actor: Who) {
    await actor.attemptsTo(attempt(searchResultFor(criteria)));
  };

When('{actor} searches for the text {string}', async function (actor: Who, text: string) {
  await search({ text }).call(this, actor);
});
When('{actor} searches for the kind {string}', async function (actor: Who, kind: string) {
  await search({ kind: kind as DocumentKind }).call(this, actor);
});
When('{actor} searches for the kind {string} with a limit of {int}', async function (actor: Who, kind: string, limit: number) {
  await search({ kind: kind as DocumentKind, limit }).call(this, actor);
});
When('{actor} searches for the facet {string} with the value {string}', async function (actor: Who, name: string, value: string) {
  await search({ facets: [{ name, value }] }).call(this, actor);
});
When('{actor} searches for the tag {string}', async function (actor: Who, tag: string) {
  await search({ tags: [tag] }).call(this, actor);
});
When('{actor} searches with no criteria at all', async function (actor: Who) {
  await search({}).call(this, actor);
});

const hitIds = (world: StoresWorld): string[] => (world.answer as DocumentSearchResult).hits.map((hit) => hit.documentId).sort();

Then('the search finds only {string}', function (this: StoresWorld, id: string) {
  assert.ok(this.refusal === undefined, `the search was refused: ${String(this.refusal)}`);
  assert.deepEqual(hitIds(this), [namespacedId(id)]);
});
Then('the search finds no documents', function (this: StoresWorld) {
  assert.deepEqual(hitIds(this), []);
});
Then('the search returns {int} hit(s) out of {int} that matched', function (this: StoresWorld, hits: number, total: number) {
  const result = this.answer as DocumentSearchResult;
  assert.equal(result.hits.length, hits);
  assert.equal(result.total, total);
});
Then('a search for the text {string} finds no documents', async function (this: StoresWorld, text: string) {
  const result = await this.observer.ask(searchResultFor({ text }));
  assert.deepEqual(result.hits, []);
});

// --- Compact ---------------------------------------------------------------------------------------------------------------

both('compacts', 'has compacted', 'the documents', async function (actor: Who) {
  await actor.attemptsTo(attempt(compactDocuments()));
});
Then('the compaction saw {int} document(s)', function (this: StoresWorld, documents: number) {
  assert.equal((this.answer as CompactionOutcome).documents, documents);
});
