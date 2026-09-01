import { defineConfig } from 'vitest/config';

import { swcDecoratorMetadata, testDefaults, workspaceAliases } from '../../../vitest.shared';

export default defineConfig({
  plugins: [swcDecoratorMetadata()],
  resolve: { alias: workspaceAliases() },
  test: {
    name: 'data-store',
    ...testDefaults,
    include: ['test/**/*.test.{ts,mts,cts}'],
  },
});
