import { defineConfig, devices } from '@playwright/test';

/**
 * Smoke tests of every interaction on the built site: `npm exec nx -- run website:smoke` (it builds the site first), or
 * `npx playwright test` from this folder against a `dist/` that is already built. They drive the pages as a reader does:
 * clicks, keys and typing, not the pages' own functions, except where a test says why.
 *
 * Needs Playwright's Chromium (`npx playwright install chromium`). Nothing leaves the machine: a request to another
 * origin is answered with an empty response by the fixture in `smoke/fixtures.ts`.
 */
const PORT = Number(process.env['SMOKE_PORT'] ?? 4329);

export default defineConfig({
  testDir: 'smoke',
  outputDir: 'smoke-results',
  timeout: 90_000,
  expect: { timeout: 30_000 },
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'smoke-report' }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    colorScheme: 'light',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 } }, testIgnore: /mobile\.spec\.ts/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    command: `node smoke/serve.mjs ${PORT}`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env['CI'],
    stdout: 'ignore',
  },
});
