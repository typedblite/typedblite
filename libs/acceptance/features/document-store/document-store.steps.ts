import assert from 'node:assert/strict';

import { Then, When, type DataTable } from '@cucumber/cucumber';
import type { Actor } from '@cucumber/screenplay';
import type { DocumentFacet, DocumentKind, DocumentSearchResult, CompactionOutcome, StoredDocument } from '@typedblite/document-store-domain';
import { namespacedId } from '@typedblite/document-store-domain';

import { attempt } from '../support/attempt.js';
import {
  addDocument,
  compactDocuments,
  documentOf,
  documentWithId,
  removeDocument,
  searchResultFor,
} from '../support/document-store.js';
import type { StoresWorld } from '../support/world.js';

type Who = Actor<StoresWorld>;

/** Every step below has a "has …" twin for `Given`: the same action, in the past tense, so a scenario reads in order. */
const both = (action: string, hasAction: string, rest: string, body: (this: StoresWorld, actor: Who, ...args: never[]) => unknown) => {
  When(`{actor} ${action} ${rest}`, body as never);
  When(`{actor} ${hasAction} ${rest}`, body as never);
};

const facetsOf = (table: DataTable): DocumentFacet[] => table.hashes().map((row) => ({ name: row['name'] as string, value: row['value'] as string }));
const read = (world: StoresWorld, id: string): Promise<StoredDocument | undefined> => world.observer.ask(documentWithId(id));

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
