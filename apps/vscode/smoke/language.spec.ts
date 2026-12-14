import { clickLine, cursor, editor, expect, FORMAT, GO_BACK, MOD, quickOpen, test, visibleText } from './vscode';

/** The language server and the grammar, as a person meets them: by opening a file, typing, hovering and pressing keys. */

test('a .tql file opens as TypeQLite, colored by the grammar', async ({ window }) => {
  await quickOpen(window, 'valid.tql');
  await expect(window.locator('.statusbar-item', { hasText: /^TypeQLite$/ }).first()).toBeVisible();
  const color = (text: string) =>
    editor(window).locator('.view-line span span', { hasText: new RegExp(`^${text}$`) }).first().evaluate((span) => getComputedStyle(span).color);
  const keyword = await color('define');
  const name = await color('person');
  expect(keyword).not.toBe(name);
  expect(await color('entity')).not.toBe(name);
});

test('an error in a schema is underlined and listed in Problems', async ({ window }) => {
  await quickOpen(window, 'invalid.typeqlite');
  await expect(editor(window).locator('.squiggly-error').first()).toBeVisible();
  await window.keyboard.press(`${MOD}+Shift+m`);
  const problems = window.locator('.markers-panel .monaco-list-row');
  await expect(problems.first()).toBeVisible();
  await expect(window.locator('.markers-panel')).toContainText('name');
  await expect(window.locator('.markers-panel')).toContainText('invalid.typeqlite');

  // Clicking the problem takes the cursor to it.
  await problems.filter({ hasNotText: 'invalid.typeqlite' }).first().click();
  await expect(cursor(window)).toHaveText(/^Ln 3, Col \d+/);
});

test('Ctrl+Space completes the labels the workspace defines', async ({ window }) => {
  await quickOpen(window, 'complete.tql');
  await clickLine(window, '$e isa nav-employment');
  await window.keyboard.press('End');
  await window.keyboard.press('Enter');
  await window.keyboard.type('$x isa nav-');
  await window.keyboard.press('Control+Space');
  const suggestions = window.locator('.editor-widget.suggest-widget .monaco-list-row');
  await expect(suggestions.filter({ hasText: 'nav-person' }).first()).toBeVisible();
  await suggestions.filter({ hasText: 'nav-person' }).first().click();
  await expect.poll(() => visibleText(window)).toContain('$x isa nav-person');
});

test('hovering a label shows its definition and documentation', async ({ window }) => {
  await quickOpen(window, 'complete.tql');
  await editor(window).locator('.view-line span', { hasText: /^nav-person$/ }).first().hover();
  const hover = window.locator('.monaco-hover:not(.hidden)').first();
  await expect(hover).toBeVisible();
  await expect(hover).toContainText('A human being');
});

test('F12 goes to the definition in another file, and Alt+Left comes back', async ({ window }) => {
  await quickOpen(window, 'complete.tql');
  await editor(window).locator('.view-line span', { hasText: /^nav-person$/ }).first().click();
  await window.keyboard.press('F12');
  await expect(window.locator('.tabs-container .tab.active')).toContainText('nav-people.typeqlite');
  await expect(cursor(window)).toHaveText(/^Ln 3,/);
  await window.keyboard.press(GO_BACK);
  await expect(window.locator('.tabs-container .tab.active')).toContainText('complete.tql');
});

test('the Format Document key formats the document', async ({ window }) => {
  await quickOpen(window, 'messy.typeqlite');
  expect(await visibleText(window)).toContain('entity   project ,');
  await editor(window).locator('.view-lines').click();
  // The formatter is the language server's: pressed before the server has started, the key finds none, as it would for
  // a person who pressed it that early. Press again until the server answers; formatting twice changes nothing.
  await expect(async () => {
    await window.keyboard.press(FORMAT);
    expect(await visibleText(window)).toBe('define\nentity project,\n    owns project-id @key;\nattribute project-id, value string;');
  }).toPass({ timeout: 60_000, intervals: [1_000, 2_000] });
  await expect(window.locator('.tabs-container .tab.active.dirty')).toBeVisible();
});

test('F2 renames a label in the schema and in the queries that use it', async ({ window }) => {
  await quickOpen(window, 'rename-schema.typeqlite');
  await editor(window).locator('.view-line span', { hasText: /^ren-thing$/ }).first().click();
  await window.keyboard.press('F2');
  const box = window.locator('.rename-box input, .rename-box textarea').first();
  await expect(box).toBeVisible();
  await box.fill('ren-renamed');
  await window.keyboard.press('Enter');
  await expect.poll(() => visibleText(window)).toContain('entity ren-renamed;');
  await quickOpen(window, 'rename-query.tql');
  await expect.poll(() => visibleText(window)).toContain('$x isa ren-renamed;');
});

test('the command palette lists the extension’s commands', async ({ window }) => {
  await window.keyboard.press(`${MOD}+Shift+p`);
  await window.locator('.quick-input-widget input').fill('>TypeDBLite: Explorer');
  const rows = window.locator('.quick-input-widget .monaco-list-row');
  await expect(rows.filter({ hasText: 'Explorer: Open a Store…' }).first()).toBeVisible();
  await window.locator('.quick-input-widget input').fill('>TypeDBLite: Ingest');
  await expect(rows.filter({ hasText: 'Ingest Documentation' }).first()).toBeVisible();
  await window.locator('.quick-input-widget input').fill('>TypeDBLite: Doc-Graph');
  await expect(rows.filter({ hasText: 'Doc-Graph: Open a Store' }).first()).toBeVisible();
  // A command that needs a notebook is offered only in one.
  await window.locator('.quick-input-widget input').fill(">Restart the Notebook's Store");
  await expect(rows.filter({ hasText: "Restart the Notebook's Store" })).toHaveCount(0);
  await window.keyboard.press('Escape');
});
