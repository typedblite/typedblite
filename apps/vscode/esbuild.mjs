// @ts-check
import { mkdirSync, writeFileSync } from 'node:fs';
import * as esbuild from 'esbuild';

/**
 * Two bundles: the extension host loads `out/extension.cjs`, which forks
 * `out/language-server/main.cjs` over IPC. Upstream's shape: `packages/langium-vscode/esbuild.mjs`
 * at `v4.3.0` (ADR-008 D8, row 4).
 *
 * They are CommonJS because that is what the extension host loads, and bundled so that the `.vsix`
 * carries no `node_modules` (`vsce.dependencies: false`). `@typedblite/language` is ESM, and esbuild
 * converts it.
 *
 * 🔴 The target follows VS Code's Node, not upstream's `ES2017`: `engines.vscode ^1.91.0` ships
 * Node 20.
 */
const minify = process.argv.includes('--minify');

const { metafile } = await esbuild.build({
  entryPoints: {
    extension: 'src/extension.ts',
    'language-server/main': 'src/language-server/main.ts',
  },
  outdir: 'out',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  external: ['vscode'],
  sourcemap: !minify,
  minify,
  logLevel: 'warning',
  metafile: true,
});
// What went into the bundles, for the third-party notices. In `dist/`, which the `.vsix` excludes.
mkdirSync('dist', { recursive: true });
writeFileSync('dist/meta.json', JSON.stringify(metafile));

// The explorer's webview scripts, run inside a webview: a browser, not Node, each a single file with no `require`. The schema graph
// bundles Cytoscape.js (MIT), so its metafile is read for the third-party notices too (`project.json`, `package`).
const webview = await esbuild.build({
  entryPoints: { panel: 'src/explorer/webview/panel.ts', 'schema-graph': 'src/explorer/webview/schema-graph.ts' },
  outdir: 'out/explorer',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  sourcemap: !minify,
  minify,
  logLevel: 'warning',
  metafile: true,
});
writeFileSync('dist/meta-webview.json', JSON.stringify(webview.metafile));

// The doc-graph explorer's webview script, the same way: a third Cytoscape copy, on purpose (ADR-018 D1).
const docGraphWebview = await esbuild.build({
  entryPoints: { 'doc-graph': 'src/doc-graph/webview/doc-graph.ts' },
  outdir: 'out/doc-graph',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  sourcemap: !minify,
  minify,
  logLevel: 'warning',
  metafile: true,
});
writeFileSync('dist/meta-doc-graph-webview.json', JSON.stringify(docGraphWebview.metafile));

// The TypeQLite Theme Bridge, a second extension that runs where the color themes are (ADR-010 D7).
await esbuild.build({
  entryPoints: { extension: 'src/theme-bridge.ts' },
  outdir: 'theme-bridge/out',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  external: ['vscode'],
  sourcemap: !minify,
  minify,
  logLevel: 'warning',
});
