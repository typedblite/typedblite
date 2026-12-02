import { defineConfig } from 'vitest/config';

import { swcDecoratorMetadata, testDefaults, workspaceAliases } from '../../vitest.shared';

export default defineConfig({
  plugins: [swcDecoratorMetadata()],
  resolve: { alias: workspaceAliases() },
  test: {
    ...testDefaults('typedblite-persistence-domain'),
    // Types only: nothing here runs, so there is nothing to test.
    passWithNoTests: true,
    include: ['src/**/*.spec.ts'],
  },
});
