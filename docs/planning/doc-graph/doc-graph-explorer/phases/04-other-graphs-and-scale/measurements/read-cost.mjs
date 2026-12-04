// What does the explorer's whole read cost at scale: the first CAP nodes by id in pages, then every edge page? (Phase 04, ADR-018 D6.)
// Phase 01's page-cost.mjs with the explorer's read pattern in place of the single calls.
//
//   node docs/planning/doc-graph/doc-graph-explorer/phases/04-other-graphs-and-scale/measurements/read-cost.mjs [nodes ...]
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
  for (const [cap, nodePage, edgePage] of [[500, 500, 500], [5000, 500, 500], [500, 5000, 10000], [5000, 5000, 10000]]) {
    const run = performance.now();
    let nodeBytes = 0;
    const nodes = [];
    while (nodes.length < Math.min(cap, size)) {
      const page = await call('graph.node.list', { 'graph-id': graphId, limit: Math.min(nodePage, cap - nodes.length), offset: nodes.length });
      nodeBytes += page.bytes;
      nodes.push(...page.envelope.data.nodes);
    }
    const nodeMs = ms(run);
    const edgeRun = performance.now();
    let edgeBytes = 0;
    let scanned = 0;
    let total = Infinity;
    const kept = new Set(nodes.map((node) => node.nodeId));
    let keptEdges = 0;
    while (scanned < total) {
      const page = await call('graph.edge.list', { 'graph-id': graphId, limit: edgePage, offset: scanned });
      edgeBytes += page.bytes;
      total = page.envelope.data.total;
      for (const edge of page.envelope.data.edges) if (kept.has(edge.sourceNodeId) && kept.has(edge.targetNodeId)) keptEdges += 1;
      scanned += page.envelope.data.edges.length;
      if (page.envelope.data.edges.length === 0) break;
    }
    console.log(`  cap ${cap}, pages of ${nodePage} nodes and ${edgePage} edges: nodes ${nodeMs} ms (${Math.round(nodeBytes / 1024)} KiB); edge scan ${ms(edgeRun)} ms over ${scanned} edges (${Math.round(edgeBytes / 1024)} KiB), ${keptEdges} kept`);
  }
  console.log(`${size} nodes, ${edges} edges (loaded in ${(loaded / 1000).toFixed(1)} s)`);
}
console.log(`driver RSS ${rss()} MiB`);
child.stdin.end();
await new Promise((done) => child.on('close', done));
rmSync(root, { recursive: true, force: true });
