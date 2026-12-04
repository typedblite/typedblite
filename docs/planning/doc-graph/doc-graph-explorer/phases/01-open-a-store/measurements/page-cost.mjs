// What does a page of a graph cost next to the whole graph, through the data store's sidecar? (Phase 01, ADR-018 D2.)
// Phase 00's list-cost.mjs with the paged calls added; run it the same way.
//
//   node docs/planning/doc-graph/doc-graph-explorer/phases/01-open-a-store/measurements/page-cost.mjs [nodes ...]
//
// Builds a project in a fresh temp directory, loads a graph of N nodes and N-1 edges (a chain with some cross links, so
// about 1.3 edges per node) through one sidecar, then times `graph.node.list` and `graph.edge.list` and measures the
// bytes each answers, on a sidecar that is already warm. Needs `apps/data-store/dist/main.mjs` (`nx run data-store:bundle`).
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../../..');
const binary = join(repo, 'apps/data-store/dist/main.mjs');
const sizes = process.argv.slice(2).map(Number).filter(Boolean);
if (sizes.length === 0) sizes.push(1000, 5000);

const root = mkdtempSync(join(tmpdir(), 'list-cost-'));
mkdirSync(join(root, '.data'));
writeFileSync(join(root, '.data/project.json'), '{"version":1,"project":"list-cost"}');

const child = spawn(process.execPath, [binary, '--sidecar', '--root', root], { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
const call = async (operation, input) => {
  child.stdin.write(`${JSON.stringify({ operation, input })}\n`);
  const { value } = await lines.next();
  const envelope = JSON.parse(value);
  if (envelope.status !== 'success') throw new Error(`${operation}: ${value}`);
  return { envelope, bytes: Buffer.byteLength(value) };
};
const ms = (from) => Math.round(performance.now() - from);
const rss = () => Math.round(process.memoryUsage().rss / 1048576);

const started = performance.now();
await call('graph.list', {});
console.log(`sidecar ready in ${ms(started)} ms (first call)`);

const KINDS = ['adr', 'feature', 'guide', 'note', 'standard'];
const LABELS = ['links-to', 'amends', 'depends-on'];
for (const size of sizes) {
  const graphId = `g${size}`;
  const loading = performance.now();
  await call('graph.create', { graph: { graphId, graphName: `Graph ${size}` } });
  for (let i = 0; i < size; i += 1) {
    await call('graph.node.add', { node: { nodeId: `${graphId}-n${i}`, graphId, label: `Document ${i}`, facets: [{ name: 'kind', value: KINDS[i % KINDS.length] }, { name: 'status', value: i % 3 ? 'complete' : 'proposed' }], revision: `r${i}` } });
  }
  let edges = 0;
  for (let i = 1; i < size; i += 1) {
    await call('graph.edge.connect', { edge: { edgeId: `${graphId}-n${i - 1}|${LABELS[i % 3]}|${graphId}-n${i}`, sourceNodeId: `${graphId}-n${i - 1}`, targetNodeId: `${graphId}-n${i}`, label: LABELS[i % 3] } });
    edges += 1;
    if (i % 3 === 0 && i > 10) {
      await call('graph.edge.connect', { edge: { edgeId: `${graphId}-n${i}|links-to|${graphId}-n${i - 10}`, sourceNodeId: `${graphId}-n${i}`, targetNodeId: `${graphId}-n${i - 10}`, label: 'links-to' } });
      edges += 1;
    }
  }
  const loaded = ms(loading);
  const nodeRun = performance.now();
  const nodes = await call('graph.node.list', { 'graph-id': graphId });
  const nodeMs = ms(nodeRun);
  const edgeRun = performance.now();
  const edgeList = await call('graph.edge.list', { 'graph-id': graphId });
  const edgeMs = ms(edgeRun);
  for (const limit of [500, 50]) {
    const pageNodes = performance.now();
    const nodePage = await call('graph.node.list', { 'graph-id': graphId, limit });
    const pageNodeMs = ms(pageNodes);
    const pageEdges = performance.now();
    const edgePage = await call('graph.edge.list', { 'graph-id': graphId, limit });
    const pageEdgeMs = ms(pageEdges);
    console.log(`  limit ${limit}: nodes ${pageNodeMs} ms, ${Math.round(nodePage.bytes / 1024)} KiB; edges ${pageEdgeMs} ms, ${Math.round(edgePage.bytes / 1024)} KiB (totals ${nodePage.envelope.data.total}, ${edgePage.envelope.data.total})`);
  }
  console.log(`${size} nodes, ${edges} edges (loaded in ${(loaded / 1000).toFixed(1)} s)`);
  console.log(`  graph.node.list ${nodeMs} ms, ${Math.round(nodes.bytes / 1024)} KiB, ${nodes.envelope.data.length} entries`);
  console.log(`  graph.edge.list ${edgeMs} ms, ${Math.round(edgeList.bytes / 1024)} KiB, ${edgeList.envelope.data.length} entries`);
}
console.log(`driver RSS ${rss()} MiB`);
child.stdin.end();
await new Promise((done) => child.on('close', done));
rmSync(root, { recursive: true, force: true });
