// @ts-check
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import * as esbuild from 'esbuild';

/**
 * The data store as one file for the editor to run: `dist/main.mjs`, every transport and the core.
 *
 * It is bundled because the extension's `.vsix` carries no `node_modules` (`vsce.dependencies: false`), and it is a separate file, run as a
 * separate process by a `node` the extension finds, because the extension never imports the data store. `node:sqlite` is a Node built-in,
 * so it stays external.
 *
 * 🔴 **ESM, not CommonJS**, unlike the engine host's bundle: `main.ts` finds out whether it is the process entry point from
 * `import.meta.url`, which a CommonJS bundle does not have. The banner gives the bundled CommonJS packages (Nest, Express) the `require`
 * they expect. As in the engine host, esbuild does not emit `design:paramtypes`, so every injected parameter names its token with
 * `@Inject`; `test/bundle.test.mts` runs this bundle to prove nothing was left to metadata.
 */
const minify = !process.argv.includes('--no-minify');

const { metafile } = await esbuild.build({
  entryPoints: { main: 'src/main.ts' },
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  tsconfig: 'tsconfig.app.json',
  bundle: true,
  external: ['@nestjs/microservices', '@nestjs/microservices/*', '@nestjs/websockets', '@nestjs/websockets/*', 'class-validator', 'class-transformer'],
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  format: 'esm',
  platform: 'node',
  target: 'node22',
  sourcemap: !minify,
  minify,
  logLevel: 'warning',
  metafile: true,
});
mkdirSync('dist', { recursive: true });
writeFileSync('dist/meta.json', JSON.stringify(metafile));

// The two schemas are read from beside the code at run time (`PS` in the bundle looks in its own directory first), and a bundle has no
// directory of the library they came from, so they ship next to it.
for (const [from, name] of [
  ['../../libs/document-store/infrastructure/src/lib', 'document-store.schema.typeqlite'],
  ['../../libs/graph-store/infrastructure/src/lib', 'graph-store.schema.typeqlite'],
]) {
  copyFileSync(`${from}/${name}`, `dist/${name}`);
}
