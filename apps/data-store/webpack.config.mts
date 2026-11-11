import { NxAppWebpackPlugin } from '@nx/webpack/app-plugin';
import { join } from 'node:path';
import { BannerPlugin } from 'webpack';

export default {
  output: {
    path: join(import.meta.dirname, '../../../dist/apps/platform/data-store'),
    clean: true,
    ...(process.env.NODE_ENV !== 'production' && {
      devtoolModuleFilenameTemplate: '[absolute-resource-path]',
    }),
  },
  plugins: [
    // `bin` makes main.js an executable npm links; without a shebang the OS has no interpreter for it once PATH invokes it
    // directly rather than via `node`. `package.publish` refuses an app whose bin file has none.
    new BannerPlugin({ banner: '#!/usr/bin/env node', raw: true, entryOnly: true }),
    new NxAppWebpackPlugin({
      target: 'node',
      compiler: 'tsc',
      main: './src/main.ts',
      tsConfig: './tsconfig.app.json',
      // 🔴 **Two** packaged schemas, and this root is the first thing to need two (ADR-017 D7).
      // `readSchemaFile` has no cwd-relative candidate, so a missing entry fails at database open
      // with a message saying it is a build defect — which it is. Shipping one of two is the easy
      // mistake, and it would look perfectly fine until whichever context was forgotten got used.
      assets: [
        {
          input: '../../../libs/platform/document-store/infrastructure/src/lib',
          glob: 'document-store.schema.typeqlite',
          output: '.',
        },
        {
          input: '../../../libs/platform/graph-store/infrastructure/src/lib',
          glob: 'graph-store.schema.typeqlite',
          output: '.',
        },
      ],
      optimization: false,
      outputHashing: 'none',
      generatePackageJson: true,
      sourceMap: true,
    }),
  ],
};
