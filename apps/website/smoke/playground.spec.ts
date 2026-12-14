import type { Page } from '@playwright/test';
import { expect, ready, test } from './fixtures';

/**
 * The playground at /playground/, inside the site: every control in its toolbar, the editor's Run key, the error's
 * Go to line, shared links in and out, and the site's theme reaching the editor. `apps/playground/test-browser/` tests
 * the playground's own page in depth; this checks that each interaction works on the site's copy of it.
 */

const SCHEMA = 'define attribute name, value string; entity person, owns name @key;';

const status = (page: Page) => page.locator('.playground #status');
const output = (page: Page) => page.locator('.playground #output');

/** Waits for the run in progress to end, and returns the status it ended with. */
async function settled(page: Page): Promise<string> {
  await expect(status(page)).toHaveText(/^(Ran in \d+ ms\.|Stopped at an error\.)$/, { timeout: 60_000 });
  return (await status(page).textContent()) ?? '';
}

/** Replaces the program as a person pasting it would: click in, select all, insert (no auto-closing quotes). */
async function type(page: Page, program: string): Promise<void> {
  await page.locator('.playground .monaco-editor .view-lines').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(program);
}

async function open(page: Page, path = '/playground/'): Promise<void> {
  await page.goto(path);
  await ready(page);
  await expect(page.locator('.playground .monaco-editor')).toBeVisible();
}

test('runs the first example when it opens', async ({ page }) => {
  await open(page);
  expect(await settled(page)).toMatch(/^Ran in/);
  await expect(page.locator('.playground #examples')).toHaveValue('people-and-companies');
  await expect(output(page)).toContainText('Alice');
  await expect(output(page)).toContainText('Acme');
});

test('the built site runs only in the browser: it never offers a TypeDB server, nor asks for one', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('__typedb')) asked.push(request.url());
  });
  await open(page);
  expect(await settled(page)).toMatch(/^Ran in/);
  await expect(page.locator('.playground [data-typedb]')).toHaveCount(0);
  await expect(page.locator('.playground #engine-choice')).toBeHidden();
  expect(asked).toEqual([]);
});

test('choosing an example loads it and runs it', async ({ page }) => {
  await open(page);
  await settled(page);
  await page.locator('.playground #examples').selectOption('types-that-inherit');
  await expect(output(page)).toContainText('Fido');
  expect(await settled(page)).toMatch(/^Ran in/);
  await expect(output(page)).toContainText('Tom');

  await page.locator('.playground #examples').selectOption('counting-and-fetching');
  await expect(output(page).locator('pre.documents')).toHaveCount(3);
});

test('typing makes it "Your program", and Run runs what was typed', async ({ page }) => {
  await open(page);
  await settled(page);
  await type(page, `${SCHEMA}\ninsert $a isa person, has name "Smoke";\nend;\nmatch $p isa person, has name $n; select $n;`);
  await expect(page.locator('.playground #examples')).toHaveValue('');
  await page.evaluate(() => document.querySelector('.playground #status')!.replaceChildren());
  await page.locator('.playground').getByRole('button', { name: 'Run', exact: true }).click();
  expect(await settled(page)).toMatch(/^Ran in/);
  await expect(output(page).locator('.step')).toHaveCount(3);
  await expect(output(page).locator('.step[data-kind="read"] td')).toHaveText('Smoke');
});

test('Ctrl+Enter in the editor runs the program', async ({ page }) => {
  await open(page);
  await settled(page);
  await type(page, `${SCHEMA}\ninsert $a isa person, has name "Keyed";`);
  await page.evaluate(() => document.querySelector('.playground #status')!.replaceChildren());
  await page.keyboard.press('ControlOrMeta+Enter');
  expect(await settled(page)).toMatch(/^Ran in/);
  await expect(output(page).locator('.step')).toHaveCount(2);
});

test('an error names its line, and Go to line selects it in the editor', async ({ page }) => {
  await open(page);
  await settled(page);
  await type(page, `${SCHEMA}\ninsert $a isa person, has name "A";\nend;\ninsert $b isa person, has name "A";\nend;\nmatch $p isa person;`);
  await page.keyboard.press('ControlOrMeta+Enter');
  const error = output(page).locator('.step.has-error .error');
  await expect(error).toContainText('Line 4:');
  expect(await settled(page)).toBe('Stopped at an error.');
  await error.getByRole('button', { name: 'Go to line' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { typedblitePlayground: { getSelectedText(): string } }).typedblitePlayground.getSelectedText())).toBe(
    'insert $b isa person, has name "A";',
  );
});

test('Stop ends a long run, and the next run starts afresh', async ({ page }) => {
  await open(page);
  await settled(page);
  const inserts = Array.from({ length: 4000 }, (_, i) => `insert $p${i} isa person, has name "p${i}";\nend;`).join('\n');
  // Set through the page's own hook: typing 4,000 statements would test the keyboard, not Stop.
  await page.evaluate((text) => (window as unknown as { typedblitePlayground: { setProgram(t: string): void } }).typedblitePlayground.setProgram(text), `${SCHEMA}\n${inserts}`);
  const run = page.locator('.playground').getByRole('button', { name: 'Run', exact: true });
  const stop = page.locator('.playground').getByRole('button', { name: 'Stop' });
  await run.click();
  await expect(stop).toBeVisible();
  await expect(run).toBeDisabled();
  await expect(page.locator('.playground #examples')).toBeDisabled();
  await stop.click();
  await expect(output(page)).toContainText('Stopped.');
  await expect(stop).toBeHidden();
  await expect(run).toBeEnabled();

  await type(page, `${SCHEMA}\nmatch $p isa person; select $p;`);
  await page.evaluate(() => document.querySelector('.playground #status')!.replaceChildren());
  await run.click();
  expect(await settled(page)).toMatch(/^Ran in/);
  await expect(output(page).locator('.step[data-kind="read"]')).toContainText('Matched 0 row(s)');
});

test('Copy link puts the program in the link, and the link opens it and runs it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await settled(page);
  const program = `${SCHEMA}\ninsert $a isa person, has name "Shared";\nend;\nmatch $p isa person, has name $n; select $n;`;
  await type(page, program);
  await page.locator('.playground').getByRole('button', { name: 'Copy link' }).click();
  await expect(status(page)).toHaveText(/^Link copied\./);
  await expect(page).toHaveURL(/\/playground\/#code=[A-Za-z0-9_-]+$/);
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(page.url());

  const other = await context.newPage();
  await open(other, new URL(link).pathname + new URL(link).hash);
  expect(await settled(other)).toMatch(/^Ran in/);
  await expect(other.locator('.playground #examples')).toHaveValue('');
  await expect(other.locator('.playground #output .step[data-kind="read"] td')).toHaveText('Shared');
  expect(await other.evaluate(() => (window as unknown as { typedblitePlayground: { getProgram(): string } }).typedblitePlayground.getProgram())).toBe(program);
});

test('a link that cannot be read opens the first example and says so, once', async ({ page }) => {
  await open(page, '/playground/#code=***');
  await expect(status(page)).toHaveText(/^Ran in \d+ ms\. That link could not be read, so here is an example\.$/, { timeout: 60_000 });
  await expect(page.locator('.playground #examples')).toHaveValue('people-and-companies');
  await expect(output(page)).toContainText('Alice');

  await page.locator('.playground').getByRole('button', { name: 'Run', exact: true }).click();
  await expect(status(page)).toHaveText(/^Ran in \d+ ms\.$/);
});

test('the site’s theme switch reaches the editor', async ({ page }) => {
  await open(page);
  const dark = () => page.locator('.playground .monaco-editor').first().evaluate((editor) => editor.classList.contains('vs-dark'));
  expect(await dark()).toBe(false);
  await page.locator('header starlight-theme-select select').selectOption('dark');
  await expect.poll(dark).toBe(true);
  await page.locator('header starlight-theme-select select').selectOption('light');
  await expect.poll(dark).toBe(false);
});
