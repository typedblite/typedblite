/**
 * `documentation.ingest`, end to end: a real project **outside this repository**, the real buses, the real stores, and the five
 * transports a person or an agent reaches it by (Phase 02 of the documentation ingest, ADR-016).
 *
 * 🔴 Every claim below is made about the shipped binary's behaviour, not about a function: the CLI and MCP are spawned processes, and
 * the kill test kills one with SIGKILL, which cannot be caught.
 */
import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { INestApplication } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { extractDocument } from '@typedblite/doc-ingest-domain';
import type { IngestReport } from '@typedblite/doc-ingest-application';
import type { RevisedDocument, StoredDocument } from '@typedblite/document-store-domain';
import { TypeDBLiteDocumentRepository } from '@typedblite/document-store-infrastructure';
import { openGraphStore, TypeDBLiteGraphRepository } from '@typedblite/graph-store-infrastructure';
import { requiredRowString } from '@typedblite/node-host';
import { SqliteEngine } from '@typedblite/runtime';

import { createDataStoreTool } from '../src/app/data-store-tool.js';
import { runApi, runRepl, runSidecar } from '../src/main.js';

const execFileAsync = promisify(execFile);
const APP = join(import.meta.dirname, '..');
const BIN = join(APP, 'out', 'main.js');
const CHILD = join(import.meta.dirname, 'fixtures', 'ingest-child.mjs');

// --- A project that is not this repository -------------------------------------------------------------------------------

const tidy: string[] = [];
afterAll(async () => {
  await Promise.all(tidy.map((path) => rm(path, { recursive: true, force: true })));
});

async function project(files: Record<string, string>, name = 'e2e'): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'ingest-e2e-'));
  tidy.push(root);
  await mkdir(join(root, '.data'), { recursive: true });
  await writeFile(join(root, '.data', 'project.json'), JSON.stringify({ version: 1, project: name }));
  await put(root, files);
  return root;
}

async function put(root: string, files: Record<string, string | null>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    if (text === null) await rm(join(root, path), { force: true });
    else {
      await mkdir(join(root, path, '..'), { recursive: true });
      await writeFile(join(root, path), text);
    }
  }
}

/**
 * `docs/group-<g>/doc-<i>.md`, with front matter, a facet that varies, and a body that carries a version marker. From the fourth on,
 * each links to the previous document of its group, so the corpus has edges: a deleted document has an edge in and an edge out.
 */
function corpus(count: number, version = 'v1', groups = 3): Record<string, string> {
  const files: Record<string, string> = {};
  for (let i = 0; i < count; i += 1) {
    const g = i % groups;
    files[`docs/group-${g}/doc-${i}.md`] =
      `---\nstatus: accepted\nowner: team-${g}\n---\n# Document ${i} of group ${g}\n${`This is ${version} of document ${i}. `.repeat(20)}\n` +
      (i >= groups ? `\nSee [the previous one](doc-${i - groups}.md).\n` : '');
  }
  return files;
}

// --- The five transports --------------------------------------------------------------------------------------------------

const ingestReport = (data: unknown): IngestReport => data as IngestReport;

async function viaCli(root: string, path: string): Promise<IngestReport> {
  const { stdout } = await execFileAsync(process.execPath, [BIN, 'documentation.ingest', '--path', path], {
    cwd: root,
    env: { ...process.env, DATA_STORE_ROOT: root },
  });
  const envelope = JSON.parse(stdout.trim().split('\n').pop() ?? '{}');
  expect(envelope.exitCode).toBe(0);
  return ingestReport(envelope.data);
}

async function viaRepl(root: string, path: string): Promise<IngestReport> {
  const input = new PassThrough();
  const output = new PassThrough();
  let text = '';
  output.on('data', (chunk: Buffer | string) => (text += String(chunk)));
  const finished = runRepl(input, output, { cwd: root });
  input.write(`documentation.ingest --path ${path}\n`);
  input.end();
  await finished;
  // The REPL prints the help, then the answer under a `DATA` heading as an indented JSON object. On Node 22 CI something else follows
  // the object in the output, so the answer is the first complete JSON value after the heading, not everything after it.
  const heading = '\nDATA\n';
  const start = text.lastIndexOf(heading);
  assert.ok(start >= 0, `no DATA section in the REPL output:\n${text.slice(-400)}`);
  return ingestReport(JSON.parse(firstJsonValue(text.slice(start + heading.length))));
}

/** The first balanced `{ ... }` in a text, skipping braces inside strings, so text after it is not parsed as JSON. */
function firstJsonValue(text: string): string {
  const open = text.indexOf('{');
  assert.ok(open >= 0, `no JSON object in:\n${text.slice(0, 400)}`);
  let depth = 0;
  let inString = false;
  for (let i = open; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (char === '\\') i += 1;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}' && (depth -= 1) === 0) return text.slice(open, i + 1);
  }
  throw new Error(`an unterminated JSON object in:\n${text.slice(0, 400)}`);
}

async function viaSidecar(root: string, path: string): Promise<IngestReport> {
  const input = new PassThrough();
  const output = new PassThrough();
  const collected: string[] = [];
  output.on('data', (chunk) => collected.push(String(chunk)));
  const finished = runSidecar(input, output, { cwd: root });
  input.write(`${JSON.stringify({ operation: 'documentation.ingest', input: { path } })}\n`);
  input.end();
  await finished;
  const envelope = JSON.parse(collected.join('').split('\n').filter(Boolean)[0] ?? '{}');
  expect(envelope.status).toBe('success');
  return ingestReport(envelope.data);
}

async function viaHttp(root: string, path: string): Promise<IngestReport> {
  process.env['DATA_STORE_PORT'] = '0';
  const api: INestApplication = await runApi({ cwd: root });
  try {
    const address = api.getHttpServer().address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const response = await fetch(`http://127.0.0.1:${port}/api/data-store/operations/documentation.ingest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path }),
    });
    expect(response.ok).toBe(true);
    return ingestReport(await response.json());
  } finally {
    await api.close();
    delete process.env['DATA_STORE_PORT'];
  }
}

async function viaMcp(root: string, path: string): Promise<IngestReport> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN, '--mcp', '--mcp-write'],
    cwd: root,
    env: { ...(process.env as Record<string, string>), DATA_STORE_ROOT: root },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'ingest-e2e', version: '0.0.0' });
  await client.connect(transport);
  try {
    const result = (await client.callTool({ name: 'documentation.ingest', arguments: { path } })) as {
      isError?: boolean;
      content: { text: string }[];
    };
    expect(result.isError).not.toBe(true);
    const parsed = JSON.parse(result.content[0]!.text);
    return ingestReport(parsed.data ?? parsed);
  } finally {
    await client.close();
  }
}

// --- The graph, read back ------------------------------------------------------------------------------------------------

interface GraphNodeRead {
  nodeId: string;
  label: string;
  facets?: { name: string; value: string }[];
  revision?: string;
}
interface GraphEdgeRead {
  edgeId: string;
  sourceNodeId: string;
  targetNodeId: string;
  label?: string;
}

/** The documentation graph as `graph.node.list` and `graph.edge.list` show it, in id order. */
async function graphSnapshot(root: string): Promise<{ nodes: GraphNodeRead[]; edges: GraphEdgeRead[] }> {
  const tool = await createDataStoreTool({ cwd: root });
  try {
    const nodes = (await tool.runtime.dispatch('graph.node.list', { 'graph-id': 'e2e:documentation' })).data as GraphNodeRead[];
    const edges = (await tool.runtime.dispatch('graph.edge.list', { 'graph-id': 'e2e:documentation' })).data as GraphEdgeRead[];
    const byId = <T extends object>(key: keyof T) => (a: T, b: T) => (String(a[key]) < String(b[key]) ? -1 : 1);
    return { nodes: [...nodes].sort(byId<GraphNodeRead>('nodeId')), edges: [...edges].sort(byId<GraphEdgeRead>('edgeId')) };
  } finally {
    await tool.close();
  }
}

/**
 * Every edge row the graph store holds, read **by its own id**, and so including an edge wired to nothing: `graph.edge.list` walks from
 * a node and cannot see one. Opened straight on the store's file, so the process that wrote it must have ended.
 */
async function edgeRows(root: string): Promise<string[]> {
  const engine = new SqliteEngine(join(root, '.data', 'graph-store', 'graph-store.db'));
  const { database } = await openGraphStore({ engine });
  try {
    const result = await database.query('match $e isa graph-edge, has edge-id $i; select $i;');
    return result.rows.map((row) => requiredRowString(row, 'i')).sort();
  } finally {
    await database.close();
  }
}

/** The edge rows a store holds that **no node can reach**: the ghosts a cascade-less node delete leaves behind. */
async function ghostEdges(root: string): Promise<string[]> {
  const walkable = new Set((await graphSnapshot(root)).edges.map((edge) => edge.edgeId));
  return (await edgeRows(root)).filter((id) => !walkable.has(id));
}

describe('documentation.ingest on all five transports', () => {
  it.each([
    ['the CLI', viaCli],
    ['the REPL', viaRepl],
    ['the sidecar', viaSidecar],
    ['HTTP', viaHttp],
    ['MCP', viaMcp],
  ] as const)('%s ingests a folder, and then a file', async (_name, ingest) => {
    const root = await project(corpus(9));

    const folder = await ingest(root, 'docs');
    expect(folder).toMatchObject({ filesRead: 9, added: 9, updated: 0, unchanged: 0, scope: { path: 'docs', folder: true } });
    expect(folder.problems.malformedFrontMatter).toEqual([]);
    // Nine documents, nine nodes; six of them link to the one before, so six edges, each labelled.
    expect(folder).toMatchObject({ graph: 'e2e:documentation', nodes: { added: 9, updated: 0, unchanged: 0, removed: 0 }, edges: { added: 6, removed: 0, unchanged: 0 } });
    const drawn = await graphSnapshot(root);
    expect(drawn.nodes).toHaveLength(9);
    expect(drawn.edges).toHaveLength(6);
    expect(drawn.edges.every((edge) => edge.label === 'links-to')).toBe(true);
    const tool = await createDataStoreTool({ cwd: root });
    try {
      const listed = await tool.runtime.dispatch('graph.list', {});
      expect(listed.data).toEqual({ graphs: [{ graphId: 'e2e:documentation', graphName: 'Documentation' }], total: 1, limit: 100, offset: 0 });
    } finally {
      await tool.close();
    }

    const file = await ingest(root, 'docs/group-1/doc-1.md');
    expect(file).toMatchObject({ filesRead: 1, added: 0, updated: 0, unchanged: 1, retired: [], scope: { path: 'docs/group-1/doc-1.md', folder: false } });
    expect(file).toMatchObject({ nodes: { added: 0, updated: 0, unchanged: 1, removed: 0 }, edges: { added: 0, removed: 0, unchanged: 0 } });
    expect(await graphSnapshot(root)).toEqual(drawn);
  }, 60_000);
});

// --- Twice, edit one byte, delete a file ----------------------------------------------------------------------------------

async function snapshot(root: string): Promise<Map<string, RevisedDocument>> {
  const tool = await createDataStoreTool({ cwd: root });
  try {
    const listed = await tool.runtime.dispatch('document.list', { limit: 1000 });
    const documents = (listed.data as { documents: { documentId: string }[] }).documents;
    const found = new Map<string, RevisedDocument>();
    for (const { documentId } of documents) {
      const got = await tool.runtime.dispatch('document.get', { 'document-id': documentId });
      found.set(documentId, got.data as RevisedDocument);
    }
    return found;
  } finally {
    await tool.close();
  }
}

async function ingestInProcess(root: string, path = 'docs'): Promise<IngestReport> {
  const tool = await createDataStoreTool({ cwd: root });
  try {
    const envelope = await tool.runtime.dispatch('documentation.ingest', { path });
    expect(envelope.status).toBe('success');
    return envelope.data as IngestReport;
  } finally {
    await tool.close();
  }
}

describe('running it again, changing one byte, and deleting a file', () => {
  it('a second run leaves the counts and every revision as the first left them, and writes nothing', async () => {
    const root = await project(corpus(30));
    const first = await ingestInProcess(root);
    const before = await snapshot(root);
    const graphBefore = await graphSnapshot(root);

    const writes = [
      vi.spyOn(TypeDBLiteDocumentRepository.prototype, 'add'),
      vi.spyOn(TypeDBLiteDocumentRepository.prototype, 'update'),
      vi.spyOn(TypeDBLiteDocumentRepository.prototype, 'remove'),
      vi.spyOn(TypeDBLiteGraphRepository.prototype, 'createGraph'),
      vi.spyOn(TypeDBLiteGraphRepository.prototype, 'addNode'),
      vi.spyOn(TypeDBLiteGraphRepository.prototype, 'updateNode'),
      vi.spyOn(TypeDBLiteGraphRepository.prototype, 'deleteNode'),
      vi.spyOn(TypeDBLiteGraphRepository.prototype, 'connect'),
      vi.spyOn(TypeDBLiteGraphRepository.prototype, 'deleteEdge'),
    ];
    let second: IngestReport;
    try {
      second = await ingestInProcess(root);
      for (const spy of writes) expect(spy).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }

    expect(first).toMatchObject({ added: 30, updated: 0, unchanged: 0 });
    expect(second).toMatchObject({ added: 0, updated: 0, unchanged: 30, retired: [] });
    expect(first).toMatchObject({ nodes: { added: 30 }, edges: { added: 27 } });
    expect(second).toMatchObject({ nodes: { added: 0, updated: 0, unchanged: 30, removed: 0 }, edges: { added: 0, removed: 0, unchanged: 27 } });
    expect(await snapshot(root)).toEqual(before);
    expect(await graphSnapshot(root), 'every node, node revision, edge and label as the first run left them').toEqual(graphBefore);
  }, 60_000);

  it('editing one byte moves only that document to the next generation', async () => {
    const files = corpus(30);
    const root = await project(files);
    await ingestInProcess(root);
    const before = await snapshot(root);

    const edited = 'docs/group-2/doc-5.md';
    await put(root, { [edited]: files[edited]!.replace('v1', 'v2') });
    const report = await ingestInProcess(root);
    const after = await snapshot(root);

    expect(report).toMatchObject({ added: 0, updated: 1, unchanged: 29 });
    for (const [id, was] of before) {
      if (id === 'e2e:group-2/doc-5') {
        expect(after.get(id)?.revision).toMatch(/^2-/);
        expect(after.get(id)?.body).not.toBe(was.body);
      } else {
        expect(after.get(id)).toEqual(was);
      }
    }
  }, 60_000);

  it('a folder run retires a deleted file’s document, and a file run does not', async () => {
    const root = await project(corpus(12));
    await ingestInProcess(root);
    await put(root, { 'docs/group-0/doc-0.md': null, 'docs/group-1/doc-1.md': null });

    const fileRun = await ingestInProcess(root, 'docs/group-2/doc-2.md');
    expect(fileRun.retired).toEqual([]);
    expect((await snapshot(root)).size).toBe(12);

    const folderRun = await ingestInProcess(root, 'docs/group-0');
    expect(folderRun.retired.map((entry) => entry.documentId)).toEqual(['e2e:group-0/doc-0']);
    const left = await snapshot(root);
    expect(left.has('e2e:group-0/doc-0')).toBe(false);
    expect(left.has('e2e:group-1/doc-1')).toBe(true);

    const wholeRun = await ingestInProcess(root);
    expect(wholeRun.retired.map((entry) => entry.documentId)).toEqual(['e2e:group-1/doc-1']);
  }, 60_000);
});

// --- The graph follows the documents -------------------------------------------------------------------------------------

describe('the graph follows the documents', () => {
  it('a node carries its document’s revision: editing a body moves it, and a stale node is corrected', async () => {
    const files = corpus(12);
    const root = await project(files);
    await ingestInProcess(root);
    const revisionOf = async (id: string) => (await snapshot(root)).get(id)?.revision;
    const nodeOf = async (id: string) => (await graphSnapshot(root)).nodes.find((node) => node.nodeId === id);

    const target = 'e2e:group-1/doc-4';
    expect((await nodeOf(target))?.revision).toBe(await revisionOf(target));
    expect((await nodeOf(target))?.revision).toMatch(/^1-/);

    await put(root, { 'docs/group-1/doc-4.md': files['docs/group-1/doc-4.md']!.replace('v1', 'v2') });
    const report = await ingestInProcess(root);
    expect(report).toMatchObject({ updated: 1, nodes: { updated: 1, unchanged: 11 } });
    expect((await nodeOf(target))?.revision).toMatch(/^2-/);
    expect((await nodeOf(target))?.revision, 'equal to its document’s after the ingest').toBe(await revisionOf(target));

    // Tampered to a stale revision, the node differs from its document until the next run corrects it.
    const tool = await createDataStoreTool({ cwd: root });
    try {
      await tool.runtime.dispatch('graph.node.update', { node: { nodeId: target, graphId: 'e2e:documentation', label: 'Tampered', revision: '1-stale' } });
    } finally {
      await tool.close();
    }
    expect((await nodeOf(target))?.revision).not.toBe(await revisionOf(target));
    const healed = await ingestInProcess(root);
    expect(healed).toMatchObject({ updated: 0, unchanged: 12, nodes: { updated: 1, unchanged: 11 } });
    expect((await nodeOf(target))?.revision).toBe(await revisionOf(target));
    expect((await nodeOf(target))?.label).toBe('Document 4 of group 1');
  }, 60_000);

  it('deleting a file and running the folder removes the document, its node and every edge touching it, and no ghost is left', async () => {
    const root = await project(corpus(12));
    await ingestInProcess(root);
    expect((await graphSnapshot(root)).edges).toHaveLength(9);

    // doc-4 links to doc-1 and doc-7 links to doc-4, so deleting doc-4 takes one edge out and one in.
    await put(root, { 'docs/group-1/doc-4.md': null });
    const report = await ingestInProcess(root);

    expect(report.retired.map((entry) => entry.documentId)).toEqual(['e2e:group-1/doc-4']);
    expect(report.nodes).toMatchObject({ removed: 1 });
    const after = await graphSnapshot(root);
    expect(after.nodes.map((node) => node.nodeId)).not.toContain('e2e:group-1/doc-4');
    expect(after.edges.map((edge) => edge.edgeId).filter((id) => id.includes('doc-4'))).toEqual([]);
    expect(after.edges).toHaveLength(7);
    expect(await ghostEdges(root), 'read edge by edge, none is wired to nothing').toEqual([]);
    expect((await edgeRows(root)).length).toBe(7);
  }, 60_000);

  it('a reference that matches nothing draws no edge and is in the report', async () => {
    const root = await project({
      'docs/architecture/adr-001-a.md': '---\nkind: adr\nextends: [adr-404]\n---\n# A\n',
      'docs/architecture/adr-002-b.md': '---\nkind: adr\nextends: [adr-001]\n---\n# B\n',
    });
    const report = await ingestInProcess(root);
    expect(report.problems.references.map((problem) => problem.type)).toEqual(['unresolved-reference']);
    expect((await graphSnapshot(root)).edges.map((edge) => edge.edgeId)).toEqual(['e2e:adr-002-b|extends|e2e:adr-001-a']);
  }, 60_000);
});

// --- A graph store from before this phase ---------------------------------------------------------------------------------

describe('a graph store written before facets, revisions and labels existed', () => {
  it('is ingested over: nothing is lost, each node reaches its document’s revision and the edges are labelled', async () => {
    const files = corpus(6);
    const root = await project(files);
    await ingestInProcess(root);
    const wanted = await graphSnapshot(root);
    expect(wanted.edges.length).toBeGreaterThan(0);

    // Replace the graph store with one written under the schema as it was: nodes with a label and nothing else, edges without a label.
    await rm(join(root, '.data', 'graph-store'), { recursive: true, force: true });
    const { NEW, OLD } = await import(pathToFileURL(join(APP, '..', '..', 'docs', 'planning', 'doc-graph', 'doc-ingest', 'phases', '03-graph', 'measurements', 'schemas.mjs')).href);
    expect(NEW).toContain('node-facet');
    expect(OLD).not.toContain('node-facet');
    const { openSchemaDatabase } = await import('@typedblite/node-host');
    const storage = join(root, '.data', 'graph-store');
    await mkdir(storage, { recursive: true });
    const engine = new SqliteEngine(join(storage, 'graph-store.db'));
    const { database } = await openSchemaDatabase({ name: 'graph-store', engine }, OLD);
    const q = (value: string) => JSON.stringify(value);
    await database.execute('insert $g isa graph, has graph-id "e2e:documentation", has graph-name "Documentation";');
    for (const node of wanted.nodes) {
      await database.execute(`insert $n isa graph-node, has node-id ${q(node.nodeId)}, has node-label ${q('Old label')}, has owning-graph-id "e2e:documentation";`);
    }
    for (const edge of wanted.edges) {
      await database.execute(
        `match $s isa graph-node, has node-id ${q(edge.sourceNodeId)}; $t isa graph-node, has node-id ${q(edge.targetNodeId)}; insert $e isa graph-edge, links (source: $s, target: $t), has edge-id ${q(edge.edgeId)};`,
      );
    }
    await database.close();

    const report = await ingestInProcess(root);

    expect(report).toMatchObject({ added: 0, updated: 0, unchanged: 6, nodes: { added: 0, updated: 6, unchanged: 0 } });
    expect(report.edges).toEqual({ added: wanted.edges.length, removed: wanted.edges.length, unchanged: 0 });
    expect(await graphSnapshot(root)).toEqual(wanted);
    expect(await ghostEdges(root)).toEqual([]);
  }, 60_000);
});

// --- A store from before this phase ---------------------------------------------------------------------------------------

describe('a document store written before revisions existed', () => {
  it('is ingested without losing a document, and only changed documents get 1-…', async () => {
    const files = corpus(6);
    const root = await project(files);

    // The store as the previous release left it: the schema without `doc-revision`, documents with none.
    const { SqliteEngine } = await import('@typedblite/runtime');
    const { openSchemaDatabase } = await import('@typedblite/node-host');
    const current = await readFile(join(APP, '..', '..', 'libs', 'document-store', 'infrastructure', 'src', 'lib', 'document-store.schema.typeqlite'), 'utf8');
    const old = current
      .replace(/# `<generation>-<digest>`[\s\S]*?attribute doc-revision, value string;\n/, '')
      .replace('owns doc-tag @card(0..),\n    owns doc-revision;', 'owns doc-tag @card(0..);');
    expect(old).not.toContain('doc-revision');
    const storage = join(root, '.data', 'document-store');
    await mkdir(storage, { recursive: true });
    const engine = new SqliteEngine(join(storage, 'document-store.db'));
    const { database } = await openSchemaDatabase({ name: 'document-store', engine }, old);
    const quote = (value: string) => JSON.stringify(value);
    for (const [path, markdown] of Object.entries(files)) {
      const { document } = extractDocument({ path, markdown, namespace: 'e2e' });
      const facets = document.facets.map((facet) => `has doc-facet ${quote(`${facet.name}:${facet.value}`)},`).join(' ');
      await database.execute(
        `insert $d isa document, has doc-id ${quote(document.documentId)}, has doc-title ${quote(document.title)}, has doc-kind ${quote(document.kind)}, has doc-path ${quote(document.path)}, ${facets} has doc-body ${quote(document.body)};`,
      );
    }
    await database.close();

    const before = await snapshot(root);
    expect(before.size).toBe(6);
    expect([...before.values()].every((document) => document.revision === undefined)).toBe(true);

    // One file changes; the rest are as they were.
    await put(root, { 'docs/group-0/doc-3.md': files['docs/group-0/doc-3.md']!.replace('v1', 'v9') });
    const report = await ingestInProcess(root);
    const after = await snapshot(root);

    expect(report).toMatchObject({ added: 0, updated: 1, unchanged: 5, retired: [], notIngested: [] });
    expect(after.size).toBe(6);
    expect(after.get('e2e:group-0/doc-3')?.revision).toMatch(/^1-/);
    for (const [id, was] of before) if (id !== 'e2e:group-0/doc-3') expect(after.get(id)).toEqual(was);
  }, 60_000);
});

// --- The kill test --------------------------------------------------------------------------------------------------------

const OLD = corpus(60, 'v1');
const LINGER = 25;

/**
 * Run the child and, when `killAfterMs` is given, SIGKILL it that long after it prints `marker`: `ready` for the start of the run
 * (the document phase), `graph` for its first write to the graph store. `graphLinger` makes every graph write pause, so the graph
 * phase is long enough to aim at. Without a kill, it returns how long the run took and how long the graph phase took.
 */
async function readyThenKillAfter(
  root: string,
  mode: 'real' | 'naive' | 'ghost',
  killAfterMs: number | undefined,
  marker: 'ready' | 'graph' = 'ready',
  graphLinger = 0,
): Promise<{ killed: boolean; ms?: number; graphMs?: number }> {
  const child = spawn(process.execPath, [CHILD, root, mode, String(LINGER), String(graphLinger)], {
    cwd: root,
    env: { ...process.env, DATA_STORE_ROOT: root },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  let killed = false;
  let timer: NodeJS.Timeout | undefined;
  let graphAt: number | undefined;
  child.stdout.on('data', (chunk: Buffer) => {
    output += String(chunk);
    if (graphAt === undefined && output.includes('graph')) graphAt = Date.now();
    if (killAfterMs !== undefined && !timer && output.includes(marker)) {
      timer = setTimeout(() => {
        killed = child.kill('SIGKILL');
      }, killAfterMs);
    }
  });
  const stderr: string[] = [];
  child.stderr.on('data', (chunk: Buffer) => stderr.push(String(chunk)));
  await new Promise<void>((resolve) => child.on('close', () => resolve()));
  clearTimeout(timer);
  if (!killed) {
    const done = /done (\d+) (\d+)/.exec(output);
    assert.ok(done, `the child neither finished nor was killed.\n${output}\n${stderr.join('')}`);
    assert.equal(done[1], '0');
    return { killed: false, ms: Number(done[2]), ...(graphAt === undefined ? {} : { graphMs: Date.now() - graphAt }) };
  }
  return { killed: true };
}

describe('the kill test', () => {
  let template: string;
  const expected = { old: new Map<string, StoredDocument>(), next: new Map<string, StoredDocument>() };

  const withFinalFiles = (): Record<string, string | null> => {
    const next = corpus(60, 'v2');
    const files: Record<string, string | null> = {};
    for (let i = 0; i < 60; i += 1) {
      const path = `docs/group-${i % 3}/doc-${i}.md`;
      if (i % 10 === 9) files[path] = null;
      else if (i % 2 === 0) files[path] = next[path]!;
    }
    // ten new documents
    for (let i = 60; i < 70; i += 1) files[`docs/group-${i % 3}/doc-${i}.md`] = corpus(70, 'v2')[`docs/group-${i % 3}/doc-${i}.md`]!;
    return files;
  };

  const finalCorpus = (): Record<string, string> => {
    const merged: Record<string, string> = { ...OLD };
    for (const [path, text] of Object.entries(withFinalFiles())) {
      if (text === null) delete merged[path];
      else merged[path] = text;
    }
    return merged;
  };

  beforeAll(async () => {
    template = await project(OLD);
    await ingestInProcess(template);
    for (const [path, markdown] of Object.entries(OLD)) {
      const { document } = extractDocument({ path, markdown, namespace: 'e2e' });
      expected.old.set(document.documentId, document);
    }
    for (const [path, markdown] of Object.entries(finalCorpus())) {
      const { document } = extractDocument({ path, markdown, namespace: 'e2e' });
      expected.next.set(document.documentId, document);
    }
  }, 120_000);

  async function fresh(): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'ingest-kill-'));
    tidy.push(root);
    await cp(template, root, { recursive: true });
    await put(root, withFinalFiles());
    return root;
  }

  const same = (a: StoredDocument | undefined, b: StoredDocument | undefined): boolean =>
    a !== undefined &&
    b !== undefined &&
    JSON.stringify([a.title, a.kind, a.path, a.body, [...a.facets].map((f) => `${f.name}:${f.value}`).sort(), [...a.tags].sort()]) ===
      JSON.stringify([b.title, b.kind, b.path, b.body, [...b.facets].map((f) => `${f.name}:${f.value}`).sort(), [...b.tags].sort()]);

  /** Every document is its old content or its new content; none that should survive is missing; none is anything else. */
  function violations(found: Map<string, RevisedDocument>): string[] {
    const bad: string[] = [];
    const ids = new Set([...expected.old.keys(), ...expected.next.keys(), ...found.keys()]);
    for (const id of ids) {
      const stored = found.get(id);
      const old = expected.old.get(id);
      const next = expected.next.get(id);
      if (!stored) {
        if (old && next) bad.push(`${id} is missing, though it exists before and after`);
        continue;
      }
      if (!same(stored, old) && !same(stored, next)) bad.push(`${id} is neither its old content nor its new content`);
    }
    return bad;
  }

  /**
   * The kill points: staggered across the run, from the **faster** of two clean runs of the same child (the first is slower, warming
   * the file cache, and a kill point measured from it can fall after a later run has finished), and kept in the first 60% (a slower machine varies more from run to run, and a point past the end of a run kills nothing).
   */
  async function killPoints(mode: 'real' | 'naive', rounds: number): Promise<number[]> {
    const runs = [];
    for (let i = 0; i < 3; i += 1) runs.push((await readyThenKillAfter(await fresh(), mode, undefined)).ms as number);
    const fastest = Math.min(...runs);
    assert.ok(fastest > 100, `a run too short to kill part-way (${fastest}ms)`);
    return Array.from({ length: rounds }, (_, k) => Math.round(fastest * (0.1 + (0.5 * k) / (rounds - 1))));
  }

  it('leaves every document at its old content or its new one, and the next run finishes the job as a clean run does', async () => {
    // The reference: a clean run, for the revisions and the report a recovered run must equal.
    const reference = await fresh();
    const referenceReport = await ingestInProcess(reference);
    const referenceRevisions = new Map([...(await snapshot(reference))].map(([id, document]) => [id, document.revision]));
    // 60 before, 6 deleted (every tenth), 10 new.
    expect(referenceReport).toMatchObject({ filesRead: 64 });

    const points = await killPoints('real', 8);
    let killed = 0;
    for (const point of points) {
      const root = await fresh();
      const outcome = await readyThenKillAfter(root, 'real', point);
      if (outcome.killed) killed += 1;

      expect(violations(await snapshot(root)), `killed after ${point}ms`).toEqual([]);

      const recovered = await ingestInProcess(root);
      const revisions = new Map([...(await snapshot(root))].map(([id, document]) => [id, document.revision]));
      expect(revisions, `after recovering from a kill at ${point}ms`).toEqual(referenceRevisions);
      // What a recovered run *did* depends on where the kill fell, so the counts are left out; what it *found* (files, problems) does not.
      const found = (report: IngestReport) => ({ ...report, added: 0, updated: 0, unchanged: 0, byKind: {}, retired: [], nodes: {}, edges: {} });
      expect(found(recovered)).toEqual(found(referenceReport));
      expect(recovered.added + recovered.updated + recovered.unchanged).toBe(referenceReport.added + referenceReport.updated + referenceReport.unchanged);

      expect(await ingestInProcess(root), 'and a further run').toMatchObject({ added: 0, updated: 0, retired: [] });
    }
    // A round that finished before its kill point still checks the invariants; this only guards against a test that kills nothing.
    expect(killed, 'at least half of the runs were actually killed part-way').toBeGreaterThanOrEqual(points.length / 2);
  }, 300_000);


  // --- The graph phase ------------------------------------------------------------------------------------------------------

  /** The documentation graph as comparable plain data: ids, labels, facet sets, revisions and edge labels. */
  const graphState = async (root: string) => {
    const { nodes, edges } = await graphSnapshot(root);
    return {
      nodes: nodes.map((node) => [node.nodeId, node.label, [...(node.facets ?? [])].map((f) => `${f.name}:${f.value}`).sort(), node.revision]),
      edges: edges.map((edge) => [edge.edgeId, edge.label]),
    };
  };

  it('🔴 killed in the graph phase, no edge is left without its node, and the next run finishes the projection as a clean run does', async () => {
    const reference = await fresh();
    await ingestInProcess(reference);
    const referenceGraph = await graphState(reference);
    expect(referenceGraph.nodes.length).toBe(64);

    // The kill points: staggered across the graph phase of a clean run (every graph write pauses, so it is long enough to aim at).
    const GRAPH_LINGER = 12;
    const runs: number[] = [];
    for (let i = 0; i < 3; i += 1) runs.push((await readyThenKillAfter(await fresh(), 'real', undefined, 'graph', GRAPH_LINGER)).graphMs as number);
    const graphPhase = Math.min(...runs);
    assert.ok(graphPhase > 300, `a graph phase too short to kill part-way (${graphPhase}ms)`);
    const points = Array.from({ length: 8 }, (_, k) => Math.round(graphPhase * (0.05 + (0.55 * k) / 7)));

    let killed = 0;
    for (const point of points) {
      const root = await fresh();
      const outcome = await readyThenKillAfter(root, 'real', point, 'graph', GRAPH_LINGER);
      if (outcome.killed) killed += 1;

      expect(violations(await snapshot(root)), `documents, killed ${point}ms into the graph phase`).toEqual([]);
      expect(await ghostEdges(root), `an edge wired to nothing, killed ${point}ms into the graph phase`).toEqual([]);

      await ingestInProcess(root);
      expect(await graphState(root), `after recovering from a kill ${point}ms into the graph phase`).toEqual(referenceGraph);
      expect(await ghostEdges(root)).toEqual([]);

      const again = await ingestInProcess(root);
      expect(again, 'and a further run writes nothing').toMatchObject({
        added: 0, updated: 0, retired: [], nodes: { added: 0, updated: 0, removed: 0 }, edges: { added: 0, removed: 0 },
      });
    }
    expect(killed, 'at least half of the runs were actually killed in the graph phase').toBeGreaterThanOrEqual(points.length / 2);
  }, 400_000);

  // 🔴 Checked to fail: a retire that removes the node row only (the behaviour before the cascade) leaves edges wired to nothing, and
  // the ghost check finds them. Without this, "no ghost edge" could pass because nothing was ever able to leave one.
  it('would leave edges wired to nothing if retiring a document removed only its node', async () => {
    const root = await fresh();
    await readyThenKillAfter(root, 'ghost', undefined);
    expect((await ghostEdges(root)).length, 'a node-only delete leaves ghost edges').toBeGreaterThan(0);

    const clean = await fresh();
    await readyThenKillAfter(clean, 'real', undefined);
    expect(await ghostEdges(clean), 'the shipped delete leaves none').toEqual([]);
  }, 120_000);

  // 🔴 Checked to fail: the same test, with the update as delete-then-insert outside a transaction, loses a document.
  it('would lose a document if the update were not one transaction', async () => {
    const points = await killPoints('naive', 10);
    const losses: string[] = [];
    for (const point of points) {
      const root = await fresh();
      await readyThenKillAfter(root, 'naive', point);
      losses.push(...violations(await snapshot(root)));
    }
    expect(losses.filter((loss) => loss.includes('is missing')).length, losses.join('\n')).toBeGreaterThan(0);
  }, 300_000);
});
