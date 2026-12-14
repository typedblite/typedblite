import type { Page } from '@playwright/test';
import { expect, quickOpen, test } from './vscode';

/** The debugger (ADR-014): F5 on a TypeQLite file stops on entry, F10 steps statement by statement, Shift+F5 stops. */

/** The text of the line the debugger has stopped on: the one the editor marks as the top stack frame. */
async function stoppedAt(window: Page): Promise<string> {
  return window.evaluate(() => {
    const editor = document.querySelector('.editor-group-container.active .monaco-editor[data-uri^="file:"]');
    const mark = editor?.querySelector<HTMLElement>('.view-overlays .debug-top-stack-frame-line')?.closest<HTMLElement>('div[style*="top"]');
    if (!editor || !mark) return '';
    const line = [...editor.querySelectorAll<HTMLElement>('.view-lines .view-line')].find((candidate) => candidate.style.top === mark.style.top);
    return (line?.innerText ?? '').replace(/\u00a0/g, ' ').trim();
  });
}

test('F5 debugs the open TypeQLite file: it stops on entry, F10 steps through each statement, and Shift+F5 ends the session', async ({ window }) => {
  await quickOpen(window, 'explore.tql');
  await window.keyboard.press('F5');
  const toolbar = window.locator('.debug-toolbar');
  await expect(toolbar).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => stoppedAt(window)).toBe('define');

  await window.keyboard.press('F10');
  await expect.poll(() => stoppedAt(window)).toMatch(/^insert \$p isa xperson/);
  await window.keyboard.press('F10');
  await expect.poll(() => stoppedAt(window)).toMatch(/^match \$p isa xperson/);

  // Each step's answer is written to the Debug Console, as the engine reports it.
  const console = window.locator('.repl');
  await expect(console).toBeVisible();
  await expect(console).toContainText('applied 2 new definition(s)');
  await expect(console).toContainText('Wrote 1 thing(s)');

  await window.keyboard.press('Shift+F5');
  await expect(toolbar).toBeHidden();
  await expect.poll(() => stoppedAt(window)).toBe('');
});
