// How long does Cytoscape's `cose` layout (the panel's) take for N nodes, headless? (Phase 04.) Needs `cytoscape` from node_modules.
// The layout is the first argument when it is not a number (default cose): layout-cost.mjs breadthfirst 5000
//   node docs/planning/doc-graph/doc-graph-explorer/phases/04-other-graphs-and-scale/measurements/layout-cost.mjs [nodes ...]
import cytoscape from 'cytoscape';
const name = process.argv.slice(2).find((arg) => Number.isNaN(Number(arg))) ?? 'cose';
const sizes = process.argv.slice(2).map(Number).filter(Boolean);
if (sizes.length === 0) sizes.push(500, 1000, 2000, 5000);
for (const size of sizes) {
  const elements = [];
  for (let i = 0; i < size; i += 1) elements.push({ data: { id: `n${i}` } });
  for (let i = 1; i < size; i += 1) {
    elements.push({ data: { id: `e${i}`, source: `n${i - 1}`, target: `n${i}` } });
    if (i % 3 === 0 && i > 10) elements.push({ data: { id: `x${i}`, source: `n${i}`, target: `n${i - 10}` } });
  }
  const started = performance.now();
  const cy = cytoscape({ headless: true, styleEnabled: false, elements });
  cy.layout({ name, animate: false, ...(name === 'cose' ? { randomize: false, numIter: size > 200 ? 300 : 1000 } : {}) }).run();
  console.log(`${name}, ${size} nodes: ${Math.round(performance.now() - started)} ms`);
}
