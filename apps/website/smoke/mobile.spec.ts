import type { Page } from '@playwright/test';
import { expect, ready, test } from './fixtures';

/** The shell on a phone-sized screen, where the sidebar and the table of contents fold away (the `mobile` project). */

/** The sidebar is a native popover on a small screen (Starlight's `sl-sidebar-pane`): it has no `aria-expanded` to read. */
const open = (page: Page) => page.locator('#starlight__sidebar').evaluate((pane) => pane.matches(':popover-open'));

test('the menu button opens the sidebar, and a link in it navigates', async ({ page }) => {
  await page.goto('/guide/getting-started/');
  await ready(page);
  const menu = page.getByRole('button', { name: 'Menu' });
  const sidebar = page.locator('#starlight__sidebar');
  await expect.poll(() => open(page)).toBe(false);
  await expect(sidebar).toBeHidden();

  await menu.click();
  await expect.poll(() => open(page)).toBe(true);
  await expect(sidebar).toBeVisible();

  await menu.click();
  await expect.poll(() => open(page)).toBe(false);
  await expect(sidebar).toBeHidden();

  await menu.click();
  await sidebar.getByRole('link', { name: 'Known limitations' }).click();
  await expect(page).toHaveURL(/\/guide\/known-limitations\/$/);
  await expect.poll(() => open(page)).toBe(false);
});

test('Escape closes the open menu', async ({ page }) => {
  await page.goto('/guide/getting-started/');
  await ready(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect.poll(() => open(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => open(page)).toBe(false);
});

test('the theme switch in the menu changes the theme', async ({ page }) => {
  await page.goto('/guide/getting-started/');
  await ready(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.locator('#starlight__sidebar starlight-theme-select select').selectOption('dark');
  expect(await page.evaluate(() => document.documentElement.dataset['theme'])).toBe('dark');
});

test('"On this page" opens and jumps to a section', async ({ page }) => {
  await page.goto('/guide/getting-started/');
  await ready(page);
  const toc = page.locator('mobile-starlight-toc');
  await toc.locator('summary').click();
  await expect(toc.locator('details')).toHaveAttribute('open');
  const entry = toc.locator('a[href^="#"]:not([href="#_top"])').nth(1);
  const hash = (await entry.getAttribute('href'))!;
  await entry.click();
  await expect(page).toHaveURL(new RegExp(`${hash}$`));
  await expect(toc.locator('details')).not.toHaveAttribute('open');
});

test('search opens full-screen and its Cancel button closes it', async ({ page }) => {
  await page.goto('/guide/getting-started/');
  await ready(page);
  await page.getByRole('button', { name: 'Search' }).click();
  const dialog = page.getByRole('dialog', { name: 'Search' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
});
