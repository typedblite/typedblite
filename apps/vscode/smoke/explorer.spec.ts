import type { Page } from '@playwright/test';
import { clickLine, command, editor, expect, pick, quickOpen, statusItem, test, webview } from './vscode';

/**
 * The explorer (ADR-017): open a store from the command palette, run statements with the CodeLens and Ctrl+Enter, read
 * the answer in each of the results panel's views, and use the store's menu in the status bar for a transaction.
 */

async function openEmptyStore(window: Page): Promise<void> {
  await command(window, 'TypeDBLite: Explorer: Open a Store…');
  await pick(window, 'In memory, empty');
  await expect(statusItem(window, 'in memory · auto')).toBeVisible();
}

/** Runs the statement on the line holding `text` with Ctrl+Enter, as the keybinding does. */
async function runLine(window: Page, text: string): Promise<void> {
  await clickLine(window, text);
  await window.keyboard.press('ControlOrMeta+Enter');
}

/** The results panel's page, once it shows an answer. */
const results = (window: Page) => webview(window, 'nav.tabs');

test('a store opened from the palette runs statements from the CodeLens and from Ctrl+Enter, and the panel shows each view', async ({ window }) => {
  await quickOpen(window, 'explore.tql');
  await openEmptyStore(window);

  // The Run lens above the define statement runs it.
  const lenses = editor(window).locator('.codelens-decoration a', { hasText: 'Run' });
  await expect(lenses).toHaveCount(3);
  await lenses.first().click();
  await expect(window.locator('.tabs-container .tab', { hasText: 'TypeDBLite results' })).toBeVisible();

  await window.locator('.tabs-container .tab', { hasText: 'explore.tql' }).click();
  await runLine(window, 'insert $p isa xperson');
  await window.locator('.tabs-container .tab', { hasText: 'explore.tql' }).click();
  await runLine(window, 'match $p isa xperson');

  const panel = await results(window);
  await panel.locator('button.tab[data-view="table"]').click();
  await expect(panel.locator('button.tab[data-view="table"]')).toHaveClass(/\bactive\b/);
  await expect(panel.locator('table thead')).toContainText('n');
  await expect(panel.locator('table tbody')).toHaveText('Ada');

  await panel.locator('button.tab[data-view="log"]').click();
  await expect(panel.locator('pre.log')).toContainText('match $p isa xperson');
  await expect(panel.locator('pre.log')).toContainText('Matched 1 row(s)');

  await panel.locator('button.tab[data-view="raw"]').click();
  await expect(panel.locator('pre.raw')).toContainText('"rows"');

  await panel.locator('button.tab[data-view="graph"]').click();
  await expect(panel.locator('.graph-count, .empty').first()).toBeVisible();
});

test('a refused statement shows its reason in the Log, and the next one still runs', async ({ window }) => {
  await quickOpen(window, 'explore.tql');
  await openEmptyStore(window);
  await runLine(window, 'match $p isa xperson');
  const panel = await results(window);
  await panel.locator('button.tab[data-view="log"]').click();
  await expect(panel.locator('pre.log')).toContainText(/Refused/);
  await expect(panel.locator('pre.log.state-refused')).toBeVisible();

  await window.locator('.tabs-container .tab', { hasText: 'explore.tql' }).click();
  await runLine(window, 'define');
  await expect(panel.locator('pre.log')).not.toHaveClass(/state-refused/);
});

test('the status bar menu begins a transaction, and Rollback discards its write', async ({ window }) => {
  await quickOpen(window, 'explore.tql');
  await openEmptyStore(window);
  await runLine(window, 'define');
  await window.locator('.tabs-container .tab', { hasText: 'explore.tql' }).click();

  await statusItem(window, 'in memory · auto').click();
  await pick(window, 'Begin a transaction');
  await expect(statusItem(window, /in memory · manual$/)).toBeVisible();

  await runLine(window, 'insert $p isa xperson');
  await expect(statusItem(window, 'in memory · manual*')).toBeVisible();

  await statusItem(window, 'in memory · manual*').click();
  await pick(window, 'Rollback');
  await expect(statusItem(window, /in memory · (auto|manual)$/)).toBeVisible();

  await window.locator('.tabs-container .tab', { hasText: 'explore.tql' }).click();
  await runLine(window, 'match $p isa xperson');
  const panel = await results(window);
  await panel.locator('button.tab[data-view="log"]').click();
  await expect(panel.locator('pre.log')).toContainText('Matched 0 row(s)');
});

test('a workspace schema that does not apply is refused with a message naming its file', async ({ window }) => {
  // The e2e workspace holds broken schemas on purpose (invalid.typeqlite, among others).
  await quickOpen(window, 'explore.tql');
  await command(window, 'TypeDBLite: Explorer: Open a Store…');
  await pick(window, "In memory, with the workspace's schema");
  await expect(window.locator('.notifications-toasts .notification-list-item').first()).toContainText('Could not open the store: invalid.typeqlite:');
  await expect(statusItem(window, 'in memory')).toBeHidden();
});

test('the schema view shows the open store’s schema after Refresh, and the status bar menu closes the store', async ({ window }) => {
  await quickOpen(window, 'explore.tql');
  await openEmptyStore(window);
  await runLine(window, 'define');

  const view = window.locator('.pane', { has: window.locator('.pane-header', { hasText: 'TypeDBLite Schema' }) });
  await expect(view).toBeVisible();
  if ((await view.locator('.pane-header').getAttribute('aria-expanded')) !== 'true') await view.locator('.pane-header').click();
  // The view reloads only when asked (ADR-017): its Refresh button, in its title bar.
  await view.locator('.pane-header').hover();
  await view.locator('.pane-header .action-label[aria-label*="Refresh"]').click();
  await expect(view).toContainText('xperson');
  await expect(view).toContainText('xname');

  await statusItem(window, 'in memory · auto').click();
  await pick(window, 'Close the store');
  await expect(statusItem(window, 'in memory')).toBeHidden();
  await expect(view).toBeHidden();
});
