import { defineConfig } from 'vitest/config';

import { swcDecoratorMetadata, testDefaults, workspaceAliases } from '../../vitest.shared';

/**
 * `test-server`: the engine contract against a live TypeDB at `TYPEDB_URL`. Never part of `test`, and not measured
 * for coverage: the adapter's coverage floor is carried by `test`, on stubs.
 */
export default defineConfig({
  plugins: [swcDecoratorMetadata()],
  resolve: { alias: workspaceAliases() },
  test: {
    ...testDefaults('typedblite-typedb-server-live'),
    include: ['server-test/**/*.test.ts'],
    coverage: { enabled: false },
  },
});
