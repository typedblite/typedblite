/**
 * In `astro dev`, lets the playground run a program on a TypeDB server as well as in the browser: it mounts the
 * playground's dev middleware (`apps/playground/src/dev/typedb-dev.ts`, built to `out/dev/typedb-dev.js` by
 * `playground:build`) at `/__typedb`, and src/pages/playground.astro gives the page that endpoint only in dev. The
 * server is `TYPEDB_URL` (default `http://localhost:8000`, where `npm run dev:typedb` starts TypeDB); the TypeDB login
 * stays in this process. The built site has no server, so it never offers the choice. Dev server only.
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const MIDDLEWARE = fileURLToPath(new URL('../../../playground/out/dev/typedb-dev.js', import.meta.url));

export function typedbDev() {
  return {
    name: 'typedblite-typedb-dev',
    hooks: {
      'astro:server:setup': ({ server, logger }) => {
        if (!existsSync(MIDDLEWARE)) {
          logger.warn('The playground is not built, so it cannot offer TypeDB. Run: npm exec nx -- run website:dev');
          return;
        }
        // 🔴 `require`, not `import()`: Astro loads its config, and so this file, in Vite's module runner, which turns an
        // `import()` here into one of its own, and it has closed by the time this hook runs ("Vite module runner has been
        // closed"). Node loads an ES module with `require` (22.12 and later) when it has no top-level `await`.
        const { typedbDevMiddleware, typedbDevSettings, shownAddress } = createRequire(import.meta.url)(MIDDLEWARE);
        const settings = typedbDevSettings(process.env);
        server.middlewares.use(typedbDevMiddleware(settings));
        logger.info(
          settings.refused
            ? `The playground will not offer TypeDB: ${settings.refused}`
            : `The playground offers TypeDB at ${shownAddress(settings.address)} when it is up (database ${settings.database}, deleted and made again on every run).`,
        );
      },
    },
  };
}
