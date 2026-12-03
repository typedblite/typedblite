import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Test } from '@nestjs/testing';
import {
  AddDocumentCommand,
  GetDocumentQuery,
  ListDocumentsQuery,
  RemoveDocumentCommand,
  UpdateDocumentCommand,
} from '@typedblite/document-store-application';
import { DocumentStoreRuntimeModule } from '@typedblite/document-store-infrastructure';
import {
  AddNodeCommand,
  ConnectNodesCommand,
  CreateGraphCommand,
  DeleteEdgeCommand,
  DeleteNodeCommand,
  ListEdgesQuery,
  ListNodesQuery,
  UpdateNodeCommand,
} from '@typedblite/graph-store-application';
import { GraphStoreRuntimeModule } from '@typedblite/graph-store-infrastructure';
import type { GraphEdge, GraphNode } from '@typedblite/graph-store-domain';
import type { DocumentListResult, RevisedDocument } from '@typedblite/document-store-domain';
import { afterEach, describe, expect, it } from 'vitest';

import { CorpusError, CorpusReader, type Corpus, type CorpusExclusion, type CorpusUnreadable } from './corpus-reader.js';
import { IngestDocumentationCommand } from './doc-ingest-messages.js';
import { DocIngestApplicationModule } from './doc-ingest-application.module.js';
import type { IngestReport } from './ingest-report.js';

/** A corpus that is only strings, which is what the port is for: no file system anywhere in this spec. */
class FakeCorpus extends CorpusReader {
  public readonly namespace = 'acme';
  public constructor(
    public files: Record<string, string>,
    public extras: { excluded?: CorpusExclusion[]; unreadable?: CorpusUnreadable[] } = {},
  ) {
    super();
  }
  public async read(path: string): Promise<Corpus> {
    const clean = path === '.' ? '' : path;
    if (Object.hasOwn(this.files, clean)) {
      return { scope: { path: clean, folder: false }, files: [{ path: clean, text: this.files[clean] as string }], excluded: [], unreadable: [] };
    }
    const prefix = clean === '' ? '' : `${clean}/`;
    const files = Object.keys(this.files)
      .filter((file) => file.startsWith(prefix))
      .sort()
      .map((file) => ({ path: file, text: this.files[file] as string }));
    if (files.length === 0 && clean !== '') throw new CorpusError(`"${path}" was not found.`, 'path-not-found');
    return { scope: { path: clean, folder: true }, files, excluded: this.extras.excluded ?? [], unreadable: this.extras.unreadable ?? [] };
  }
}

const adr = (title: string, extra = '') => `---\nkind: adr\nstatus: accepted\n---\n# ${title}\n${extra}`;

async function open(corpus: FakeCorpus) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      await DocumentStoreRuntimeModule.forRepository({ inMemory: true }),
      await GraphStoreRuntimeModule.forRepository({ inMemory: true }),
      DocIngestApplicationModule.withReader({ provide: CorpusReader, useValue: corpus }),
    ],
  }).compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  const commands = app.get(CommandBus);
  const queries = app.get(QueryBus);

  const written: string[] = [];
  /** Every write to the graph, by command name, so "writes nothing" can be asserted on the graph as well. */
  const graphWritten: string[] = [];
  const execute = commands.execute.bind(commands);
  commands.execute = ((command: object) => {
    if (command instanceof AddDocumentCommand || command instanceof UpdateDocumentCommand || command instanceof RemoveDocumentCommand) {
      written.push(command.constructor.name);
    }
    if (
      command instanceof CreateGraphCommand ||
      command instanceof AddNodeCommand ||
      command instanceof UpdateNodeCommand ||
      command instanceof DeleteNodeCommand ||
      command instanceof ConnectNodesCommand ||
      command instanceof DeleteEdgeCommand
    ) {
      graphWritten.push(command.constructor.name);
    }
    return execute(command as never);
  }) as typeof commands.execute;

  return {
    app,
    written,
    graphWritten,
    nodes: async () => ((await queries.execute(new ListNodesQuery('acme:documentation'))) as readonly GraphNode[]).slice().sort((a, b) => (a.nodeId < b.nodeId ? -1 : 1)),
    edges: async () => ((await queries.execute(new ListEdgesQuery('acme:documentation'))) as readonly GraphEdge[]).slice().sort((a, b) => (a.edgeId < b.edgeId ? -1 : 1)),
    ingest: (path: string) => commands.execute(new IngestDocumentationCommand(path)) as Promise<IngestReport>,
    get: (id: string) => queries.execute(new GetDocumentQuery(id)) as Promise<RevisedDocument | undefined>,
    listing: async (pathPrefix?: string) =>
      ((await queries.execute(new ListDocumentsQuery(pathPrefix ? { pathPrefix } : {}))) as DocumentListResult).documents.map((d) => d.documentId),
    commands,
  };
}

let current: Awaited<ReturnType<typeof open>> | undefined;
afterEach(async () => {
  await current?.app.close();
  current = undefined;
});
const start = async (files: Record<string, string>, extras?: ConstructorParameters<typeof FakeCorpus>[1]) => {
  const corpus = new FakeCorpus(files, extras);
  current = await open(corpus);
  return { corpus, ...current };
};

describe('documentation.ingest: what is written', () => {
  it('adds new documents and counts them, in total and by kind', async () => {
    const { ingest, get } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/planning/p/checklist.md': '# Checklist\n',
    });

    const report = await ingest('docs');

    expect(report).toMatchObject({ filesRead: 2, added: 2, updated: 0, unchanged: 0, retired: [], notIngested: [] });
    expect(report.byKind).toEqual({ adr: { added: 1, updated: 0, unchanged: 0 }, checklist: { added: 1, updated: 0, unchanged: 0 } });
    expect((await get('acme:adr-001-a'))?.title).toBe('A');
  });

  // 🔴 The central property: a second identical run writes nothing at all, so no revision moves.
  it('writes nothing, and changes no revision, when the same ingest is run again', async () => {
    const { ingest, get, written } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/planning/p/checklist.md': '# Checklist\n',
    });
    await ingest('docs');
    const before = (await get('acme:adr-001-a'))?.revision;
    written.length = 0;

    const report = await ingest('docs');

    expect(written).toEqual([]);
    expect(report).toMatchObject({ added: 0, updated: 0, unchanged: 2, retired: [] });
    expect((await get('acme:adr-001-a'))?.revision).toBe(before);
  });

  it('updates a changed document in place, moves only its revision, and leaves the rest', async () => {
    const { ingest, get, corpus, written } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/architecture/adr-002-b.md': adr('B'),
    });
    await ingest('docs');
    const untouched = (await get('acme:adr-002-b'))?.revision;
    written.length = 0;
    corpus.files['docs/architecture/adr-001-a.md'] = adr('A', 'Now with more words.\n');

    const report = await ingest('docs');

    expect(written).toEqual(['UpdateDocumentCommand']);
    expect(report).toMatchObject({ added: 0, updated: 1, unchanged: 1 });
    expect((await get('acme:adr-001-a'))?.revision).toMatch(/^2-/);
    expect((await get('acme:adr-002-b'))?.revision).toBe(untouched);
  });

  it('treats a change of a facet as a change', async () => {
    const { ingest, corpus } = await start({ 'docs/architecture/adr-001-a.md': adr('A') });
    await ingest('docs');
    corpus.files['docs/architecture/adr-001-a.md'] = adr('A').replace('accepted', 'superseded');

    expect(await ingest('docs')).toMatchObject({ updated: 1, unchanged: 0 });
  });
});

describe('documentation.ingest: a file, and a folder', () => {
  it('a single file replaces that document and sweeps nothing', async () => {
    const { ingest, listing } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/architecture/adr-002-b.md': adr('B'),
    });
    await ingest('docs');

    const report = await ingest('docs/architecture/adr-001-a.md');

    expect(report).toMatchObject({ filesRead: 1, unchanged: 1, retired: [] });
    expect(await listing()).toEqual(['acme:adr-001-a', 'acme:adr-002-b']);
  });

  it('a single file whose kind changed replaces its document rather than leaving two for one path', async () => {
    const { ingest, corpus, listing } = await start({ 'docs/x/thing.md': adr('Thing') });
    await ingest('docs/x/thing.md');
    corpus.files['docs/x/thing.md'] = adr('Thing').replace('kind: adr', 'kind: note');

    const report = await ingest('docs/x/thing.md');

    expect(report.added).toBe(1);
    expect(report.retired).toHaveLength(1);
    expect(await listing()).toHaveLength(1);
  });

  it('a folder retires the stored documents under it that are no longer on disk', async () => {
    const { ingest, corpus, listing } = await start({
      'docs/a/one.md': '# One\n',
      'docs/a/two.md': '# Two\n',
    });
    await ingest('docs');
    delete corpus.files['docs/a/two.md'];

    const report = await ingest('docs/a');

    expect(report.retired).toEqual([{ documentId: 'acme:a/two', path: 'docs/a/two.md' }]);
    expect(await listing()).toEqual(['acme:a/one']);
  });

  // 🔴 A folder touches nothing outside itself, even when what is outside is absent from this run's disk.
  it('a folder touches nothing outside the folder', async () => {
    const { ingest, corpus, listing, written } = await start({
      'docs/a/one.md': '# One\n',
      'docs/b/other.md': '# Other\n',
      'docs/ab/lookalike.md': '# Lookalike\n',
    });
    await ingest('docs');
    delete corpus.files['docs/b/other.md'];
    delete corpus.files['docs/ab/lookalike.md'];
    written.length = 0;

    const report = await ingest('docs/a');

    expect(report.retired).toEqual([]);
    expect(written).toEqual([]);
    expect(await listing()).toEqual(['acme:a/one', 'acme:ab/lookalike', 'acme:b/other']);
  });

  it('does not retire a document whose file exists but could not be read, or that sits under an excluded directory', async () => {
    const { ingest, corpus, listing } = await start({
      'docs/kept.md': '# Kept\n',
      'docs/locked.md': '# Locked\n',
      'docs/node_modules/pkg/readme.md': '# Pkg\n',
    });
    await ingest('docs');
    delete corpus.files['docs/locked.md'];
    delete corpus.files['docs/node_modules/pkg/readme.md'];
    corpus.extras = {
      unreadable: [{ path: 'docs/locked.md', reason: 'EACCES' }],
      excluded: [{ path: 'docs/node_modules', reason: 'node_modules' }],
    };

    const report = await ingest('docs');

    expect(report.retired).toEqual([]);
    expect(report.unreadable).toEqual([{ path: 'docs/locked.md', reason: 'EACCES' }]);
    expect(report.excluded).toEqual([{ path: 'docs/node_modules', reason: 'node_modules' }]);
    expect(await listing()).toHaveLength(3);
  });

  it('ingests the project root as a folder', async () => {
    const { ingest, listing } = await start({ 'README.md': '# Readme\n', 'docs/a.md': '# A\n' });
    expect(await ingest('.')).toMatchObject({ scope: { path: '', folder: true }, added: 2 });
    expect(await listing()).toHaveLength(2);
  });
});

describe('documentation.ingest: what a folder run retires', () => {
  const byHand = {
    documentId: 'acme:handmade',
    title: 'Added by hand',
    kind: 'note' as const,
    path: 'docs/handmade.md',
    body: 'an agent wrote this through document.add',
    facets: [],
    tags: [],
  };

  // 🔴 ADR-016 D9: the folder is the source of truth for what is under it. A document an agent added by hand with a path under the
  // folder and no file on disk is retired, and the report names it, so it is never a surprise.
  it('retires a document added by hand under the folder, and names it', async () => {
    const { ingest, commands, listing } = await start({ 'docs/a.md': '# A\n' });
    await commands.execute(new AddDocumentCommand(byHand));

    const report = await ingest('docs');

    expect(report.retired).toEqual([{ documentId: 'acme:handmade', path: 'docs/handmade.md' }]);
    expect(await listing()).toEqual(['acme:a']);
  });

  it('leaves it alone when the ingest is of a single file, or of a folder it is not under', async () => {
    const { ingest, commands, listing } = await start({ 'docs/a.md': '# A\n', 'notes/n.md': '# N\n' });
    await commands.execute(new AddDocumentCommand(byHand));

    expect((await ingest('docs/a.md')).retired).toEqual([]);
    expect((await ingest('notes')).retired).toEqual([]);
    expect(await listing()).toContain('acme:handmade');
  });
});

describe('documentation.ingest: the shape of the report', () => {
  // Phase 03 adds `graph`, `nodes` and `edges`, and this spec is the one that pins the exact key list, so adding a key is a decision
  // made here and not a drift. Each addition was optional to a reader of the Phase 02 report.
  it('is exactly these keys, the graph ones added in Phase 03', async () => {
    const { ingest } = await start({ 'docs/a.md': '# A\n[b](./b.md)\n', 'docs/b.md': '# B\n' });

    const report = await ingest('docs');

    expect(Object.keys(report).sort()).toEqual(
      ['added', 'byKind', 'edges', 'excluded', 'filesRead', 'graph', 'nodes', 'notIngested', 'problems', 'retired', 'scope', 'unchanged', 'unreadable', 'updated'],
    );
    expect(Object.keys(report.nodes).sort()).toEqual(['added', 'removed', 'unchanged', 'updated']);
    expect(Object.keys(report.edges).sort()).toEqual(['added', 'removed', 'unchanged']);
    expect(report.edges).toEqual({ added: 1, removed: 0, unchanged: 0 });
  });
});

describe('documentation.ingest: the known set', () => {
  const linking = { 'docs/a.md': '# A\n[b](./b.md)\n', 'docs/b.md': '# B\n' };

  it('lets a single-file ingest resolve a link to a document ingested earlier', async () => {
    const { ingest } = await start(linking);
    await ingest('docs');

    const report = await ingest('docs/a.md');

    expect(report.problems.links).toEqual([]);
  });

  it('reports the same link as unresolved when the target was never ingested, and draws nothing', async () => {
    const { ingest } = await start({ 'docs/a.md': linking['docs/a.md'] });

    const report = await ingest('docs/a.md');

    expect(report.problems.links).toHaveLength(1);
    expect(report.problems.links[0]).toMatchObject({ type: 'unresolved-link', file: 'docs/a.md', line: 2 });
    expect(report).toMatchObject({ added: 1 });
  });

  it('reports a reference that matches several documents as ambiguous, and one that matches none as unresolved', async () => {
    const { ingest } = await start({
      'docs/architecture/adr-001-one.md': adr('One'),
      'docs/architecture/adr-001-two.md': adr('Two'),
      'docs/x.md': '---\nextends: adr-001\nsupersedes: adr-999\n---\n# X\n',
    });

    const report = await ingest('docs');

    expect(report.problems.references.map((p) => p.type).sort()).toEqual(['ambiguous-reference', 'unresolved-reference']);
    expect(report.problems.references.every((p) => p.file === 'docs/x.md')).toBe(true);
  });
});

describe('documentation.ingest: problems are data', () => {
  // 🔴 A run that finds problems is a run that worked: it returns a report and does not throw, so the exit code is 0.
  it('reports malformed front matter and an unknown kind by file, stores both documents, and does not throw', async () => {
    const { ingest, listing } = await start({
      'docs/bad.md': '---\nkind: [unclosed\n---\n# Bad\n',
      'docs/odd.md': '---\nkind: poem\n---\n# Odd\n',
      'docs/fine.md': '# Fine\n',
    });

    const report = await ingest('docs');

    expect(report.problems.malformedFrontMatter.map((p) => p.file)).toEqual(['docs/bad.md']);
    expect(report.problems.unknownKinds.map((p) => p.file)).toEqual(['docs/odd.md']);
    expect(report.added).toBe(3);
    expect(await listing()).toHaveLength(3);
  });

  it('reports a file it cannot identify as not ingested, with its reason, and ingests the rest', async () => {
    const { ingest } = await start({ 'docs/a:b.md': '# Colon\n', 'docs/ok.md': '# Ok\n' });

    const report = await ingest('docs');

    expect(report.notIngested).toHaveLength(1);
    expect(report.notIngested[0]?.path).toBe('docs/a:b.md');
    expect(report.added).toBe(1);
  });

  it('refuses a path nothing holds, with the reader\'s own error, which is the one way it exits non-zero', async () => {
    const { ingest } = await start({ 'docs/a.md': '# A\n' });
    await expect(ingest('docs/missing')).rejects.toMatchObject({ code: 'path-not-found', exitCode: 3 });
  });
});

describe('documentation.ingest: the graph', () => {
  const withRefs = (title: string, refs: string, body = '') => `---\nkind: adr\nstatus: accepted\n${refs}---\n# ${title}\n${body}`;

  it('projects a node per document: its id, its title, its facets and the revision of the document it was drawn from', async () => {
    const { ingest, nodes, get } = await start({
      'docs/architecture/adr-001-a.md': adr('Alpha'),
      'docs/planning/p/checklist.md': '# Checklist\n',
    });

    const report = await ingest('docs');

    const held = await nodes();
    expect(held.map((node) => node.nodeId)).toEqual(['acme:adr-001-a', 'acme:planning/p/checklist']);
    const alpha = held[0] as GraphNode;
    expect(alpha.label).toBe('Alpha');
    expect(alpha.facets).toEqual(expect.arrayContaining([{ name: 'status', value: 'accepted' }, { name: 'kind', value: 'adr' }]));
    expect(alpha.revision).toBe((await get('acme:adr-001-a'))?.revision);
    expect(alpha.revision).toMatch(/^1-/);
    expect(report.graph).toBe('acme:documentation');
    expect(report.nodes).toEqual({ added: 2, updated: 0, unchanged: 0, removed: 0 });
  });

  it('draws an edge per resolved reference and link, labelled, with the id source|label|target', async () => {
    const { ingest, edges } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/architecture/adr-002-b.md': withRefs('B', 'extends: [adr-001]\n', 'See [the first](adr-001-a.md).\n'),
    });

    const report = await ingest('docs');

    expect(await edges()).toEqual([
      { edgeId: 'acme:adr-002-b|extends|acme:adr-001-a', sourceNodeId: 'acme:adr-002-b', targetNodeId: 'acme:adr-001-a', label: 'extends' },
      { edgeId: 'acme:adr-002-b|links-to|acme:adr-001-a', sourceNodeId: 'acme:adr-002-b', targetNodeId: 'acme:adr-001-a', label: 'links-to' },
    ]);
    expect(report.edges).toEqual({ added: 2, removed: 0, unchanged: 0 });
  });

  it('🔴 writes nothing to either store the second time', async () => {
    const { ingest, written, graphWritten, nodes, edges } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/architecture/adr-002-b.md': withRefs('B', 'extends: [adr-001]\n'),
    });
    await ingest('docs');
    const before = { nodes: await nodes(), edges: await edges() };
    written.length = 0;
    graphWritten.length = 0;

    const report = await ingest('docs');

    expect(written).toEqual([]);
    expect(graphWritten).toEqual([]);
    expect(report.nodes).toEqual({ added: 0, updated: 0, unchanged: 2, removed: 0 });
    expect(report.edges).toEqual({ added: 0, removed: 0, unchanged: 1 });
    expect({ nodes: await nodes(), edges: await edges() }).toEqual(before);
  });

  it('🔴 a node follows its document: edit a body and the node takes the new revision, and its edges stay', async () => {
    const { ingest, corpus, nodes, edges, get } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/architecture/adr-002-b.md': withRefs('B', 'extends: [adr-001]\n'),
    });
    await ingest('docs');
    const oldRevision = (await nodes())[0]?.revision;
    corpus.files['docs/architecture/adr-001-a.md'] = adr('A', 'More words.\n');

    const report = await ingest('docs');

    const moved = (await nodes())[0] as GraphNode;
    expect(moved.revision).toMatch(/^2-/);
    expect(moved.revision).not.toBe(oldRevision);
    expect(moved.revision).toBe((await get('acme:adr-001-a'))?.revision);
    expect(report.nodes).toMatchObject({ added: 0, updated: 1, unchanged: 1 });
    expect(await edges()).toHaveLength(1);
  });

  it('🔴 corrects a node whose revision, label or facets went stale', async () => {
    const { ingest, commands, nodes, get } = await start({ 'docs/architecture/adr-001-a.md': adr('A') });
    await ingest('docs');
    await commands.execute(new UpdateNodeCommand({ nodeId: 'acme:adr-001-a', graphId: 'acme:documentation', label: 'Tampered', revision: '9-stale' }));

    const report = await ingest('docs');

    const healed = (await nodes())[0] as GraphNode;
    expect(healed.label).toBe('A');
    expect(healed.revision).toBe((await get('acme:adr-001-a'))?.revision);
    expect(healed.facets?.length).toBeGreaterThan(0);
    expect(report.nodes).toMatchObject({ updated: 1, unchanged: 0 });
    expect(report.unchanged).toBe(1);
  });

  it('🔴 deletes the outgoing edge a document no longer draws, and leaves the edges other documents draw at it', async () => {
    const { ingest, corpus, edges } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/architecture/adr-002-b.md': withRefs('B', 'extends: [adr-001]\n'),
      'docs/architecture/adr-003-c.md': withRefs('C', 'amends: [adr-002]\n'),
    });
    await ingest('docs');
    expect((await edges()).map((edge) => edge.label).sort()).toEqual(['amends', 'extends']);
    corpus.files['docs/architecture/adr-002-b.md'] = adr('B');

    const report = await ingest('docs');

    expect((await edges()).map((edge) => edge.edgeId)).toEqual(['acme:adr-003-c|amends|acme:adr-002-b']);
    expect(report.edges).toEqual({ added: 0, removed: 1, unchanged: 1 });
  });

  it('a label that changes is a different edge: the old one goes and the new one is drawn', async () => {
    const { ingest, corpus, edges } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/architecture/adr-002-b.md': withRefs('B', 'extends: [adr-001]\n'),
    });
    await ingest('docs');
    corpus.files['docs/architecture/adr-002-b.md'] = withRefs('B', 'amends: [adr-001]\n');

    const report = await ingest('docs');

    expect((await edges()).map((edge) => edge.label)).toEqual(['amends']);
    expect(report.edges).toEqual({ added: 1, removed: 1, unchanged: 0 });
  });

  it('🔴 retiring a document removes its node and every edge touching it, outgoing and incoming', async () => {
    const { ingest, corpus, nodes, edges } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/architecture/adr-002-b.md': withRefs('B', 'extends: [adr-001]\n'),
      'docs/architecture/adr-003-c.md': withRefs('C', 'extends: [adr-002]\n'),
    });
    await ingest('docs');
    delete corpus.files['docs/architecture/adr-002-b.md'];

    const report = await ingest('docs');

    expect(report.retired.map((entry) => entry.documentId)).toEqual(['acme:adr-002-b']);
    expect((await nodes()).map((node) => node.nodeId)).toEqual(['acme:adr-001-a', 'acme:adr-003-c']);
    expect(await edges()).toEqual([]);
    expect(report.nodes.removed).toBe(1);
  });

  it('a single file projects its own node and edges and sweeps nothing', async () => {
    const { ingest, corpus, nodes, edges } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/architecture/adr-002-b.md': withRefs('B', 'extends: [adr-001]\n'),
    });
    await ingest('docs');
    delete corpus.files['docs/architecture/adr-001-a.md'];
    corpus.files['docs/architecture/adr-002-b.md'] = withRefs('B', 'extends: [adr-001]\n', 'Edited.\n');

    const report = await ingest('docs/architecture/adr-002-b.md');

    expect(report.retired).toEqual([]);
    expect(report.nodes).toMatchObject({ updated: 1, removed: 0 });
    expect((await nodes()).map((node) => node.nodeId)).toEqual(['acme:adr-001-a', 'acme:adr-002-b']);
    expect(await edges()).toHaveLength(1);
  });

  it('a reference that matches nothing, or several documents, draws no edge and is in the report', async () => {
    const { ingest, edges } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/architecture/adr-001-b.md': adr('B'),
      'docs/architecture/adr-009-z.md': withRefs('Z', 'extends: [adr-001, adr-404]\n'),
    });

    const report = await ingest('docs');

    expect(await edges()).toEqual([]);
    expect(report.problems.references.map((problem) => problem.type).sort()).toEqual(['ambiguous-reference', 'unresolved-reference']);
    expect(report.edges).toEqual({ added: 0, removed: 0, unchanged: 0 });
  });

  it('gives a node to a stored document that has none when an edge needs it (a store from before the graph)', async () => {
    const { ingest, commands, nodes, edges } = await start({ 'docs/architecture/adr-002-b.md': withRefs('B', 'extends: [adr-001]\n') });
    // adr-001 was stored by an ingest that did not write the graph: it is a document with no node.
    await commands.execute(
      new AddDocumentCommand({
        documentId: 'acme:adr-001-a',
        title: 'A',
        kind: 'adr',
        path: 'docs/architecture/adr-001-a.md',
        body: '# A',
        facets: [{ name: 'status', value: 'accepted' }],
        tags: [],
      }),
    );

    const report = await ingest('docs/architecture/adr-002-b.md');

    expect((await nodes()).map((node) => node.nodeId)).toEqual(['acme:adr-001-a', 'acme:adr-002-b']);
    expect((await nodes())[0]?.label).toBe('A');
    expect((await nodes())[0]?.revision).toMatch(/^1-/);
    expect(await edges()).toHaveLength(1);
    expect(report.nodes.added).toBe(2);
  });

  it('leaves a node that no document owns alone, since the run only touches the documents it read', async () => {
    const { ingest, commands, nodes } = await start({ 'docs/architecture/adr-001-a.md': adr('A') });
    await ingest('docs');
    await commands.execute(new AddNodeCommand({ nodeId: 'by-hand', graphId: 'acme:documentation', label: 'By hand' }));

    const report = await ingest('docs');

    expect((await nodes()).map((node) => node.nodeId)).toContain('by-hand');
    expect(report.nodes.removed).toBe(0);
  });

  it('draws an edge again with its label when the graph holds it without one (an edge from before labels)', async () => {
    const { ingest, commands, edges } = await start({
      'docs/architecture/adr-001-a.md': adr('A'),
      'docs/architecture/adr-002-b.md': withRefs('B', 'extends: [adr-001]\n'),
    });
    await ingest('docs');
    await commands.execute(new DeleteEdgeCommand('acme:adr-002-b|extends|acme:adr-001-a'));
    await commands.execute(
      new ConnectNodesCommand({ edgeId: 'acme:adr-002-b|extends|acme:adr-001-a', sourceNodeId: 'acme:adr-002-b', targetNodeId: 'acme:adr-001-a' }),
    );
    expect((await edges())[0]?.label).toBeUndefined();

    const report = await ingest('docs');

    expect((await edges())[0]?.label).toBe('extends');
    expect(report.edges).toEqual({ added: 1, removed: 1, unchanged: 0 });
  });

  it('creates the graph once and leaves it alone after', async () => {
    const { ingest, graphWritten } = await start({ 'docs/architecture/adr-001-a.md': adr('A') });
    await ingest('docs');
    expect(graphWritten.filter((name) => name === 'CreateGraphCommand')).toHaveLength(1);
    await ingest('docs');
    expect(graphWritten.filter((name) => name === 'CreateGraphCommand')).toHaveLength(1);
  });
});
