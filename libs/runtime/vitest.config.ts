import { defineConfig } from 'vitest/config';

import { swcDecoratorMetadata, testDefaults, workspaceAliases } from '../../vitest.shared';

const defaults = testDefaults('typedblite-runtime');

export default defineConfig({
  plugins: [swcDecoratorMetadata()],
  resolve: { alias: workspaceAliases() },
  test: {
    ...defaults,
    include: ['test/**/*.test.ts'],
    // 🔴 **`fts-parity.test.ts` is not in the routine run** — see `vitest.oracle.config.ts`. It
    // needs a live Nouveau index of an external documentation store; re-runnable on demand:
    // `nx run typedblite-runtime:test-oracle`.
    exclude: ['test/fts-parity.test.ts'],
    coverage: {
      ...defaults.coverage,
      // 🔴 Out of the unit floor by name. Nothing else here may be excluded to pass it (testing.md).
      exclude: [
        ...defaults.coverage.exclude,
        // The WASM SQLite binding (ADR-009): it needs the WASM build and, in a browser, OPFS, which the Node unit run does
        // not load. It is run by `typedblite-runtime:test-wasm` (this suite on WASM) and `test-browser` (a real Chromium).
        'src/wasm.ts',
      ],
    },
  },
});
