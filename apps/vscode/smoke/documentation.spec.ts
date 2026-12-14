import { command, expect, test, webview } from './vscode';

/**
 * The documentation ingest and the doc-graph panel (ADR-016, ADR-018), through the data store bundled in the extension:
 * the Explorer's context menu ingests a folder, and the palette opens the doc-graph of the project.
 */

test.use({
  files: {
    '.data/project.json': JSON.stringify({ version: 1, project: 'smoke' }),
    'ingest-docs/a.md': '---\nkind: guide\n---\n# Alpha\n\nSee [the second](b.md).\n',
    'ingest-docs/b.md': '---\nkind: reference\n---\n# Beta\n\nThe second document.\n',
  },
});

test('Ingest Documentation on a folder in the Explorer reads it, and the doc-graph panel draws and searches it', async ({ window }) => {
  const folder = window.locator('.explorer-folders-view .monaco-list-row', { hasText: /^ingest-docs$/ }).first();
  await expect(folder).toBeVisible();
  await folder.click({ button: 'right' });
  const item = window.locator('.context-view .monaco-menu .action-item', { hasText: 'Ingest Documentation' }).first();
  await expect(item).toBeVisible();
  // VS Code's menus act on the keyboard as reliably as on the mouse; a synthetic click on an item is not always taken.
  await item.hover();
  await expect(item).toHaveClass(/\bfocused\b/);
  await window.keyboard.press('Enter');
  await expect(item).toBeHidden();

  const toast = window.locator('.notifications-toasts .notification-list-item').first();
  await expect(toast).toBeVisible({ timeout: 60_000 });
  await expect(toast).toContainText(/2/);
  await toast.hover();
  await toast.getByRole('button', { name: 'Show report' }).click();
  await expect(window.locator('.panel .output-view, .panel [id="workbench.panel.output"]').first()).toBeVisible();

  await command(window, 'TypeDBLite: Doc-Graph: Open a Store');
  const panel = await webview(window, '#search', 90_000);
  await expect(panel.locator('#legend')).toContainText('guide');
  await expect(panel.locator('#legend')).toContainText('reference');
  await panel.locator('#search').fill('second');
  await panel.locator('#search-go').click();
  await expect(panel.locator('#search-notice')).not.toBeEmpty();
  await panel.locator('#search-clear').click();
  await expect(panel.locator('#search')).toHaveValue('');
});
