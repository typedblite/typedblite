import { defineConfig } from 'vitest/config';

import { swcDecoratorMetadata, testDefaults, workspaceAliases } from '../../vitest.shared';

const defaults = testDefaults('typeqlite-language');

export default defineConfig({
  plugins: [swcDecoratorMetadata()],
  resolve: { alias: workspaceAliases() },
  test: {
    ...defaults,
    // 🔴 `test/*.spec.ts`, not `src/`. This project keeps its suites beside the grammar rather
    // than next to the source, so the shared include pattern misses them entirely.
    include: ['test/**/*.spec.ts'],
    coverage: {
      ...defaults.coverage,
      // 🔴 Out of the unit floor by name. Nothing else here may be excluded to pass it (testing.md).
      exclude: [
        ...defaults.coverage.exclude,
        // Langium's generated AST: a type guard and a reflection entry per rule, written by `langium-generate` from the
        // grammar and never by hand. The grammar's specs exercise the guards that matter through the code that uses them.
        'src/generated/ast.ts',
      ],
    },
  },
});
