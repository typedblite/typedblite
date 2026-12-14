import { test as base, expect, type Page } from '@playwright/test';

/**
 * Every smoke test's page, with two rules:
 *
 * - **Hermetic.** A request to another origin (the badges on the home page, a font) is answered with an empty
 *   response, so a test passes or fails on this site alone and works offline.
 * - **Quiet.** A console error, an uncaught exception, a failed request or a 4xx/5xx answer from the site fails the
 *   test when it ends, unless the test expected it (`problems.allow`). A page that "works" while logging errors is not
 *   working.
 */
export interface Problems {
  /** What went wrong on the page so far. */
  readonly list: string[];
  /** Ignore problems matching this pattern for the rest of the test (a 404 the test asked for). */
  allow(pattern: RegExp): void;
}

export const test = base.extend<{ problems: Problems }>({
  problems: [
    async ({ page, baseURL }, use) => {
      const origin = new URL(baseURL!).origin;
      const list: string[] = [];
      const allowed: RegExp[] = [];
      const note = (problem: string) => {
        if (!allowed.some((pattern) => pattern.test(problem))) list.push(problem);
      };
      await page.context().route(
        (url) => url.origin !== origin && (url.protocol === 'http:' || url.protocol === 'https:'),
        (route) =>
          route.request().resourceType() === 'image'
            ? route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>' })
            : route.fulfill({ status: 204, body: '' }),
      );
      const watch = (target: Page) => {
        target.on('console', (message) => {
          if (message.type() === 'error') note(`console: ${message.text()}`);
        });
        target.on('pageerror', (error) => note(`uncaught: ${error.message}`));
        target.on('requestfailed', (request) => {
          // A navigation that a later one replaced, or a stream the page closed, is not a fault.
          const reason = request.failure()?.errorText ?? '';
          if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(reason)) return;
          note(`request failed: ${request.url()} (${reason})`);
        });
        target.on('response', (response) => {
          if (response.status() >= 400 && response.url().startsWith(origin)) note(`${response.status()}: ${response.url()}`);
        });
      };
      watch(page);
      page.context().on('page', watch);
      await use({ list, allow: (pattern) => allowed.push(pattern) });
      expect(list, 'the page reported problems').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Waits until Starlight's scripts have upgraded the page (the search button is enabled once its script runs). */
export async function ready(page: Page): Promise<void> {
  await expect(page.locator('site-search button[data-open-modal]')).toBeEnabled();
}
