import { defineConfig } from '@playwright/test';

/**
 * Interactive smoke tests of the installed extension in a real VS Code, driven with Playwright's Electron support:
 * `npm exec nx -- run typeqlite-vscode:smoke` (it packages the extension first), or `npx playwright test` from this
 * folder once `dist/` holds the packages. Where `e2e/suite.ts` calls the extension's API from inside the editor, these
 * press the keys and click the things a person would, and read what the window draws.
 *
 * One VS Code at a time: each window starts a language server, an engine host and, for some tests, a data store, and
 * two at once make the timings depend on the machine.
 */
export default defineConfig({
  testDir: 'smoke',
  testMatch: /\.spec\.ts$/,
  outputDir: 'smoke-results/tests',
  globalSetup: './smoke/install.ts',
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 30_000 },
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'smoke-report' }]],
  use: { trace: 'retain-on-failure' },
});
