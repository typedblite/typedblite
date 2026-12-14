import { expect, MOD, quickOpen, test, webview } from './vscode';

/** The Markdown preview colors a TypeQLite fence in the editor's theme colors (ADR-010). */

test('the preview of a Markdown file colors its TypeQLite fence', async ({ window }) => {
  await quickOpen(window, 'plain.md');
  await window.keyboard.press(`${MOD}+Shift+v`);
  // VS Code turns the editor into the preview in place: the same tab, now showing the rendered page.
  // The preview draws the page, then draws it again once the fence is highlighted, replacing its frame: read it whole,
  // and read again if the frame was replaced meanwhile.
  await expect(async () => {
    const preview = await webview(window, 'pre code');
    await expect(preview.locator('h1')).toHaveText('A guide that is not a notebook', { timeout: 2_000 });
    const code = preview.locator('pre code').first();
    await expect(code).toContainText('define entity widget;', { timeout: 2_000 });
    const color = (text: string) => code.locator('span', { hasText: new RegExp(`^${text}$`) }).first().evaluate((span) => getComputedStyle(span).color, undefined, { timeout: 2_000 });
    expect(await color('define')).not.toBe(await color('widget'));
  }).toPass({ timeout: 60_000 });
});
