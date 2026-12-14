import type { Page } from '@playwright/test';
import { expect, ready, test } from './fixtures';

/**
 * The notebook at /try/: Run all, each cell's ▶, the cell keys (Ctrl+Enter, Shift+Enter), Stop and Restart.
 * `apps/playground/test-browser/notebook.test.ts` plays the guide against its answers; this checks the controls on
 * the site's copy of the page.
 */

interface NotebookHook {
  cellCount(): number;
  setSource(index: number, text: string): void;
  state(index: number): string | undefined;
  status(): string | null;
}

const cell = (page: Page, index: number) => page.locator(`.nb-cell[data-cell="${index}"]`);
const hook = <R>(page: Page, call: (h: NotebookHook, arg: number | string) => R, arg: number | string = 0) =>
  page.evaluate(([source, value]) => new Function('h', 'arg', `return (${source})(h, arg)`)((window as unknown as { typedbliteNotebook: NotebookHook }).typedbliteNotebook, value), [call.toString(), arg] as const);

async function open(page: Page): Promise<void> {
  await page.goto('/try/');
  await ready(page);
  await expect(cell(page, 0).locator('.monaco-editor')).toBeVisible();
}

test('Run all runs every cell in order and stops at the refusal the guide ends on', async ({ page }) => {
  await open(page);
  const count = await page.locator('.nb-cell').count();
  expect(count).toBe(9);
  await page.getByRole('button', { name: 'Run all' }).click();
  await expect(page.locator('#nb-status')).toHaveText(`Stopped at cell ${count}: it was refused.`, { timeout: 90_000 });
  for (let index = 0; index < count - 1; index += 1) await expect(cell(page, index)).toHaveAttribute('data-state', 'done');
  await expect(cell(page, count - 1)).toHaveAttribute('data-state', 'failed');
  await expect(cell(page, count - 1).locator('.nb-error')).toContainText('TypeQLite refused this statement');
  await expect(page.locator('.nb-label')).toHaveText(Array.from({ length: count }, (_, i) => `[${i + 1}]`));
  await expect(page.getByRole('button', { name: 'Run all' })).toBeEnabled();
});

test('a cell’s ▶ runs that cell alone', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Run cell 1', exact: true }).click();
  await expect(cell(page, 0)).toHaveAttribute('data-state', 'done');
  await expect(cell(page, 0).locator('.nb-label')).toHaveText('[1]');
  await expect(cell(page, 1)).toHaveAttribute('data-state', 'idle');
  await expect(page.locator('#nb-status')).toHaveText('Done.');
});

test('Ctrl+Enter runs the cell being edited, and Shift+Enter runs it and moves to the next', async ({ page }) => {
  await open(page);
  await cell(page, 0).locator('.monaco-editor .view-lines').click();
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(cell(page, 0)).toHaveAttribute('data-state', 'done');

  await cell(page, 1).locator('.monaco-editor .view-lines').click();
  await page.keyboard.press('Shift+Enter');
  await expect(cell(page, 1)).toHaveAttribute('data-state', 'done');
  await expect(cell(page, 1).locator('.nb-label')).toHaveText('[2]');
  // Monaco marks the editor that has focus (its input is a textarea or an EditContext, depending on the browser).
  await expect(cell(page, 2).locator('.monaco-editor').first()).toHaveClass(/\bfocused\b/);
  await expect(cell(page, 1).locator('.monaco-editor').first()).not.toHaveClass(/\bfocused\b/);
});

test('Stop ends a long cell, and the notebook can run again', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Run cell 1', exact: true }).click();
  await expect(cell(page, 0)).toHaveAttribute('data-state', 'done');
  const inserts = Array.from({ length: 4000 }, (_, i) => `insert $b${i} isa book, has title "t${i}", has author "a", has status "to-read";`).join('\n');
  // Set through the page's own hook: typing 4,000 statements would test the keyboard, not Stop.
  await hook(page, (h, text) => h.setSource(1, text as string), inserts);
  await page.getByRole('button', { name: 'Run cell 2', exact: true }).click();
  const stop = page.locator('#nb-stop');
  await expect(stop).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run all' })).toBeDisabled();
  await stop.click();
  await expect(cell(page, 1)).toHaveAttribute('data-state', 'failed');
  await expect(cell(page, 1).locator('.nb-outputs')).toContainText('The engine stopped');
  await expect(stop).toBeHidden();
  await expect(page.getByRole('button', { name: 'Run all' })).toBeEnabled();

  await page.getByRole('button', { name: 'Run cell 1', exact: true }).click();
  await expect(cell(page, 0)).toHaveAttribute('data-state', 'done');
});

test('Restart empties the store and the page: a cell that needs the schema is then refused', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Restart' }).click();
  await expect(page.locator('#nb-status')).toHaveText('Nothing to restart yet: no cell has run.');

  await page.getByRole('button', { name: 'Run cell 1', exact: true }).click();
  await expect(cell(page, 0)).toHaveAttribute('data-state', 'done');
  await page.getByRole('button', { name: 'Run cell 2', exact: true }).click();
  await expect(cell(page, 1)).toHaveAttribute('data-state', 'done');

  await page.getByRole('button', { name: 'Restart' }).click();
  await expect(page.locator('#nb-status')).toHaveText(/^Restarted/);
  await expect(page.locator('.nb-outputs > *')).toHaveCount(0);
  await expect(page.locator('.nb-cell[data-state="idle"]')).toHaveCount(9);

  await page.getByRole('button', { name: 'Run cell 3', exact: true }).click();
  await expect(cell(page, 2)).toHaveAttribute('data-state', 'failed');
  await expect(cell(page, 2).locator('.nb-label')).toHaveText('[1]');
  await expect(cell(page, 2).locator('.nb-outputs')).toContainText('no schema has been applied');
});

test('the site’s theme switch reaches the cells’ editors', async ({ page }) => {
  await open(page);
  const dark = () => cell(page, 0).locator('.monaco-editor').first().evaluate((editor) => editor.classList.contains('vs-dark'));
  expect(await dark()).toBe(false);
  await page.locator('header starlight-theme-select select').selectOption('dark');
  await expect.poll(dark).toBe(true);
});
