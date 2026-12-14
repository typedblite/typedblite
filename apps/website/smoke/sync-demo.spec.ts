import type { FrameLocator, Page } from '@playwright/test';
import { expect, ready, test } from './fixtures';

/**
 * The sync demo at /sync-demo/: adding and checking tasks on each device, cutting a device off and reconnecting it,
 * taking the hub down and back up, Reset, and the site's theme reaching the devices. Each test has a browser context of
 * its own, so its stores (OPFS) start empty. `website/scripts/check-sync-demo.mjs` (run by `website:check`) also
 * checks the colors.
 */

const DEVICES = ['A', 'B', 'C'] as const;
type Device = (typeof DEVICES)[number];

const device = (page: Page, name: Device): FrameLocator => page.frameLocator(`iframe[title="Device ${name}"]`);
const titles = (page: Page, name: Device) => device(page, name).locator('#tasks li .title');
const hub = (page: Page) => page.locator('.sync-demo');

async function open(page: Page): Promise<void> {
  await page.goto('/sync-demo/');
  await ready(page);
  await expect(hub(page).locator('#bh-state')).toHaveText('Hub up', { timeout: 60_000 });
  for (const name of DEVICES) await expect(device(page, name).locator('#status')).toHaveText('Online · in sync', { timeout: 60_000 });
}

async function add(page: Page, name: Device, title: string, how: 'button' | 'enter' = 'button'): Promise<void> {
  const frame = device(page, name);
  await frame.getByRole('textbox', { name: 'New task' }).fill(title);
  if (how === 'button') await frame.getByRole('button', { name: 'Add' }).click();
  else await frame.getByRole('textbox', { name: 'New task' }).press('Enter');
  await expect(frame.getByRole('textbox', { name: 'New task' })).toHaveValue('');
}

test('starts with the hub up, three devices online and nothing in them', async ({ page }) => {
  await open(page);
  await expect(hub(page).locator('#bh-count')).toHaveText('0');
  for (const name of DEVICES) {
    await expect(device(page, name).locator('#device')).toContainText(`Device ${name}`);
    await expect(device(page, name).locator('#empty')).toBeVisible();
  }
});

test('a task added on one device reaches the others and the hub, by button and by Enter', async ({ page }) => {
  await open(page);
  await add(page, 'A', 'Smoke from A');
  for (const name of DEVICES) await expect(titles(page, name)).toHaveText(['Smoke from A']);
  await expect(hub(page).locator('#bh-tasks')).toContainText('Smoke from A — Device A');
  await expect(hub(page).locator('#bh-count')).toHaveText('1');

  await add(page, 'B', 'Smoke from B', 'enter');
  for (const name of DEVICES) await expect(titles(page, name)).toContainText(['Smoke from B']);
  await expect(hub(page).locator('#bh-count')).toHaveText('2');
});

test('an empty title adds nothing', async ({ page }) => {
  await open(page);
  await add(page, 'A', '   ');
  await expect(device(page, 'A').locator('#empty')).toBeVisible();
  await expect(titles(page, 'A')).toHaveCount(0);
});

test('checking a task on one device checks it everywhere', async ({ page }) => {
  await open(page);
  await add(page, 'A', 'Check me');
  await expect(titles(page, 'B')).toHaveText(['Check me']);
  await device(page, 'B').getByRole('checkbox', { name: 'Check me' }).check();
  for (const name of DEVICES) {
    await expect(device(page, name).getByRole('checkbox', { name: 'Check me' })).toBeChecked();
    await expect(device(page, name).locator('#tasks li').first()).toHaveClass(/\bdone\b/);
  }
  await expect(hub(page).locator('#bh-tasks')).toContainText('✓ Check me');

  await device(page, 'C').getByRole('checkbox', { name: 'Check me' }).uncheck();
  for (const name of DEVICES) await expect(device(page, name).getByRole('checkbox', { name: 'Check me' })).not.toBeChecked();
});

test('a disconnected device keeps working, and its changes arrive when it reconnects', async ({ page }) => {
  await open(page);
  const c = device(page, 'C');
  await c.getByRole('button', { name: 'Disconnect' }).click();
  await expect(c.locator('#status')).toHaveText('Offline — working locally');
  await expect(c.getByRole('button', { name: 'Reconnect' })).toHaveAttribute('aria-pressed', 'true');

  await add(page, 'C', 'Written offline');
  await expect(titles(page, 'C')).toHaveText(['Written offline']);
  await expect(c.locator('#pending')).toHaveText('1 change waiting to sync');
  await add(page, 'A', 'Written online');
  await expect(titles(page, 'B')).toHaveText(['Written online']);
  await expect(titles(page, 'C')).toHaveText(['Written offline']);

  await c.getByRole('button', { name: 'Reconnect' }).click();
  await expect(c.locator('#status')).toHaveText('Online · in sync');
  await expect(c.getByRole('button', { name: 'Disconnect' })).toHaveAttribute('aria-pressed', 'false');
  await expect(c.locator('#pending')).toHaveText('');
  // The order of the two tasks is each device's own; what matters is that both are on every device.
  for (const name of DEVICES) await expect.poll(async () => (await titles(page, name).allInnerTexts()).sort()).toEqual(['Written offline', 'Written online']);
  await expect(hub(page).locator('#bh-count')).toHaveText('2');
});

test('with the hub down the devices keep working, and converge when it comes back', async ({ page }) => {
  await open(page);
  await hub(page).getByRole('button', { name: 'Take the hub down' }).click();
  await expect(hub(page).locator('#bh-state')).toHaveText('Hub down');
  await expect(hub(page).locator('#bh-count')).toHaveText('–');
  for (const name of DEVICES) await expect(device(page, name).locator('#status')).toHaveText('Offline — working locally');

  await add(page, 'A', 'While the hub was down');
  await expect(device(page, 'A').locator('#pending')).toHaveText('1 change waiting to sync');
  await expect(titles(page, 'B')).toHaveCount(0);

  await hub(page).getByRole('button', { name: 'Bring the hub back up' }).click();
  await expect(hub(page).locator('#bh-state')).toHaveText('Hub up', { timeout: 60_000 });
  for (const name of DEVICES) await expect(titles(page, name)).toHaveText(['While the hub was down'], { timeout: 60_000 });
  await expect(hub(page).locator('#bh-count')).toHaveText('1');
  await expect(hub(page).getByRole('button', { name: 'Take the hub down' })).toBeVisible();
});

test('Reset the demo wipes every store and starts again', async ({ page }) => {
  await open(page);
  await add(page, 'A', 'Before the reset');
  for (const name of DEVICES) await expect(titles(page, name)).toHaveText(['Before the reset']);
  await hub(page).getByRole('button', { name: 'Reset the demo' }).click();
  await expect(hub(page).locator('#bh-state')).toHaveText('Hub up', { timeout: 60_000 });
  for (const name of DEVICES) {
    await expect(device(page, name).locator('#status')).toHaveText('Online · in sync', { timeout: 60_000 });
    await expect(device(page, name).locator('#empty')).toBeVisible();
  }
  await expect(hub(page).locator('#bh-count')).toHaveText('0');
});

test('the site’s theme switch reaches every device', async ({ page }) => {
  await open(page);
  const background = (name: Device) => device(page, name).locator('body').evaluate((body) => getComputedStyle(body).backgroundColor);
  const light = await background('A');
  await page.locator('header starlight-theme-select select').selectOption('dark');
  for (const name of DEVICES) await expect.poll(() => background(name)).not.toBe(light);
  await page.locator('header starlight-theme-select select').selectOption('light');
  for (const name of DEVICES) await expect.poll(() => background(name)).toBe(light);
});
