/**
 * Serves the built site (`dist/`) for the Playwright smoke tests, the way the deployment does (cloudflare.config.ts):
 * a folder is its `index.html`, a folder asked for without its slash is redirected to it, and a missing path is the
 * site's own 404 page with status 404.
 *
 *   node smoke/serve.mjs [port]     (default 4329; `playwright.config.ts` starts it)
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const PORT = Number(process.argv[2] ?? process.env['SMOKE_PORT'] ?? 4329);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  // Pagefind's index.
  '.pf_meta': 'application/octet-stream',
  '.pf_index': 'application/octet-stream',
  '.pf_fragment': 'application/octet-stream',
};

if (!existsSync(join(DIST, 'index.html'))) {
  console.error(`No built site in ${DIST}: run \`npm exec nx -- run website:build-site\` first.`);
  process.exit(1);
}

const send = (response, status, file) => {
  response.writeHead(status, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(response);
};

createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return response.writeHead(400).end();
  }
  const file = normalize(join(DIST, path));
  if (!file.startsWith(DIST + sep) && file !== DIST) return response.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) {
    if (!path.endsWith('/')) return response.writeHead(307, { location: `${url.pathname}/${url.search}` }).end();
    const index = join(file, 'index.html');
    return existsSync(index) ? send(response, 200, index) : send(response, 404, join(DIST, '404.html'));
  }
  if (existsSync(file)) return send(response, 200, file);
  if (existsSync(`${file}.html`)) return send(response, 200, `${file}.html`);
  return send(response, 404, join(DIST, '404.html'));
}).listen(PORT, '127.0.0.1', () => console.log(`serving ${DIST} on http://127.0.0.1:${PORT}`));
