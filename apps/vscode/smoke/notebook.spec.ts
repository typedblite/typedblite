import type { Page } from '@playwright/test';
import { expect, quickOpen, test, webview } from './vscode';

/**
 * The notebook (ADR-012): a `.tql.md` file opens as a notebook, Run All runs its cells on the engine host, a refused
 * cell is marked, and the toolbar's Restart empties the store.
 */

const codeCells = (window: Page) => window.locator('.notebookOverlay .monaco-list-row.code-cell-row');
const markdownCells = (window: Page) => window.locator('.notebookOverlay .monaco-list-row.markdown-cell-row');

/** A button in the notebook's toolbar by its label (some show it as text, others only as their accessible name). */
const toolbar = (window: Page, label: string) =>
  window.locator('.notebookOverlay .notebook-toolbar-container .action-label', { hasText: label }).or(window.locator(`.notebookOverlay .notebook-toolbar-container .action-label[aria-label^="${label}"]`)).first();

async function open(window: Page): Promise<void> {
  await quickOpen(window, 'run.tql.md');
  await expect(window.locator('.notebookOverlay')).toBeVisible();
  await expect(codeCells(window)).toHaveCount(5);
}

/** If the editor asks which kernel to use, take the extension's. */
async function chooseKernelIfAsked(window: Page): Promise<void> {
  const picker = window.locator('.quick-input-widget .monaco-list-row', { hasText: /TypeQLite|TypeDBLite/ }).first();
  if (await picker.isVisible({ timeout: 2_000 }).catch(() => false)) await picker.click();
}

test('a .tql.md file opens as a notebook of Markdown and TypeQLite cells', async ({ window }) => {
  await open(window);
  await expect(markdownCells(window)).toHaveCount(1);
  // A Markdown cell is drawn in the notebook's webview.
  const rendered = await webview(window, 'text=Run me');
  await expect(rendered.getByRole('heading', { name: 'Run me' })).toBeVisible();
  await expect(codeCells(window).first()).toContainText('define attribute title');
  await expect(codeCells(window).nth(1)).toContainText('insert $b isa book, has title "Dune";');
  // The kernel is the extension's, chosen without asking: the toolbar names it.
  await expect(window.locator('.notebookOverlay .notebook-toolbar-container', { hasText: 'TypeQLite' })).toBeVisible();
});

test('Run All runs the cells: their answers are shown, and the refused cell is marked', async ({ window }) => {
  await open(window);
  await toolbar(window, 'Run All').click();
  await chooseKernelIfAsked(window);

  // Outputs are drawn in the notebook's output webview.
  const outputs = await webview(window, 'text=Dune', 90_000);
  await expect(outputs.getByText('Dune').first()).toBeVisible();
  // The fourth code cell inserts a type that does not exist: it fails, and says why.
  await expect(codeCells(window).nth(3).locator('.codicon-notebook-state-error')).toBeVisible();
  await expect(outputs.getByText(/nonexistent-type/).first()).toBeVisible();
  for (const index of [0, 1, 2]) await expect(codeCells(window).nth(index).locator('.codicon-notebook-state-success')).toBeVisible();
});

test('a cell runs from its own Run button, and Restart empties the store so it is then refused', async ({ window }) => {
  await open(window);
  const first = codeCells(window).nth(0);
  await first.hover();
  await first.locator('.run-button-container .action-label').first().click();
  await chooseKernelIfAsked(window);
  await expect(first.locator('.codicon-notebook-state-success')).toBeVisible({ timeout: 90_000 });

  await toolbar(window, "Restart the Notebook's Store").click();
  const second = codeCells(window).nth(1);
  await second.hover();
  await second.locator('.run-button-container .action-label').first().click();
  await expect(second.locator('.codicon-notebook-state-error')).toBeVisible({ timeout: 60_000 });
  const outputs = await webview(window, 'text=/schema/i');
  await expect(outputs.getByText(/schema/i).first()).toBeVisible();
});
