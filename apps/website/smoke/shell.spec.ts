import { expect, ready, test } from './fixtures';

/** The site's shell, on every page: Starlight's header, search, theme switch, sidebar, table of contents and footer. */

test.describe('home page', () => {
  test('the hero actions lead to the notebook and the tour, and to GitHub', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await expect(page.getByRole('link', { name: 'View on GitHub' })).toHaveAttribute('href', 'https://github.com/typedblite/typedblite');

    await page.getByRole('link', { name: 'Five-minute tour' }).first().click();
    await expect(page).toHaveURL(/\/guide\/five-minute-tour\/$/);
    await expect(page.locator('h1')).toHaveText(/^Five-minute tour/);

    await page.goBack();
    await page.locator('.hero').getByRole('link', { name: 'Try it in your browser' }).click();
    await expect(page).toHaveURL(/\/try\/$/);
    await expect(page.locator('h1')).toHaveText('Try it in your browser');
  });

  test('the tabs switch panels by click and by arrow key', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    const tabs = page.locator('starlight-tabs').first();
    const tab = (name: string) => tabs.getByRole('tab', { name, exact: true });
    // Starlight links a tab to its panel by `href`, not `aria-controls`.
    const panel = async (name: string) => tabs.locator((await tab(name).getAttribute('href'))!);
    await expect(tab('Schema')).toHaveAttribute('aria-selected', 'true');

    await tab('Write').click();
    await expect(tab('Write')).toHaveAttribute('aria-selected', 'true');
    await expect(tab('Schema')).toHaveAttribute('aria-selected', 'false');
    await expect(await panel('Write')).toBeVisible();
    await expect(await panel('Schema')).toBeHidden();

    await tab('Write').press('ArrowRight');
    await expect(tab('Query')).toHaveAttribute('aria-selected', 'true');
    await expect(tab('Query')).toBeFocused();
    await expect(await panel('Query')).toBeVisible();
  });

  test('a code block’s copy button copies its code', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    await ready(page);
    const block = page.locator('.expressive-code', { hasText: 'npm install @typedblite/runtime' }).first();
    await block.hover();
    await block.getByRole('button', { name: 'Copy to clipboard' }).click();
    await expect(block.locator('.copy [aria-live]')).toHaveText('Copied!');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('npm install @typedblite/runtime');
  });
});

test.describe('header', () => {
  test('the site title returns home, and the GitHub link is the repository', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    await expect(page.locator('header .social-icons a', { hasText: 'GitHub' })).toHaveAttribute('href', 'https://github.com/typedblite/typedblite');
    await page.locator('header a.site-title').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('.hero')).toBeVisible();
  });

  test('search opens from its button, finds pages, and goes to one', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    await page.getByRole('button', { name: 'Search' }).click();
    const dialog = page.getByRole('dialog', { name: 'Search' });
    await expect(dialog).toBeVisible();
    const box = dialog.getByRole('searchbox').or(dialog.getByRole('textbox')).first();
    await expect(box).toBeFocused();
    await box.fill('replication');
    const results = dialog.locator('a[href*="/"]').filter({ hasText: /\S/ });
    await expect(results.first()).toBeVisible();
    const href = await results.first().getAttribute('href');
    await results.first().click();
    await expect(page).toHaveURL(new RegExp(href!.replace(/[#?].*$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    await expect(dialog).toBeHidden();
  });

  test('search opens with Ctrl+K and closes with Escape', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    const dialog = page.getByRole('dialog', { name: 'Search' });
    await page.keyboard.press('Control+k');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('the search box counts its results, and Clear empties it', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    await page.getByRole('button', { name: 'Search' }).click();
    const dialog = page.getByRole('dialog', { name: 'Search' });
    const box = dialog.getByRole('searchbox').or(dialog.getByRole('textbox')).first();
    await box.fill('conformance');
    await expect(dialog).toContainText(/\d+ results? for conformance/);
    await dialog.getByRole('button', { name: 'Clear' }).click();
    await expect(box).toHaveValue('');
    await expect(dialog).not.toContainText(/results? for conformance/);
  });

  test('the theme switch sets dark and light, keeps the choice across pages, and auto follows the system', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    const select = page.locator('header starlight-theme-select select');
    const theme = () => page.evaluate(() => document.documentElement.dataset['theme']);
    expect(await theme()).toBe('light');

    await select.selectOption('dark');
    expect(await theme()).toBe('dark');
    await page.getByRole('link', { name: 'Five-minute tour' }).first().click();
    await expect(page).toHaveURL(/five-minute-tour/);
    expect(await theme()).toBe('dark');
    await expect(page.locator('header starlight-theme-select select')).toHaveValue('dark');

    await page.locator('header starlight-theme-select select').selectOption('light');
    expect(await theme()).toBe('light');

    await page.locator('header starlight-theme-select select').selectOption('auto');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(theme).toBe('dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(theme).toBe('light');
  });
});

test.describe('sidebar', () => {
  test('marks the current page and moves to another', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    const sidebar = page.locator('#starlight__sidebar');
    await expect(sidebar.locator('a[aria-current="page"]')).toHaveText('Getting started');
    await sidebar.getByRole('link', { name: 'Known limitations' }).click();
    await expect(page).toHaveURL(/\/guide\/known-limitations\/$/);
    await expect(page.locator('#starlight__sidebar a[aria-current="page"]')).toHaveText('Known limitations');
  });

  test('a collapsed group opens and closes, and stays open on the next page', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    const group = (label: string) => page.locator('#starlight__sidebar details').filter({ has: page.locator(':scope > summary', { hasText: label }) }).first();
    const project = group('Project');
    await expect(project).not.toHaveAttribute('open');
    await expect(project.getByRole('link', { name: 'Contributing' })).toBeHidden();

    await project.locator(':scope > summary').click();
    await expect(project).toHaveAttribute('open');
    await expect(project.getByRole('link', { name: 'Contributing' })).toBeVisible();

    await page.locator('#starlight__sidebar').getByRole('link', { name: 'Five-minute tour' }).click();
    await expect(page).toHaveURL(/five-minute-tour/);
    await expect(group('Project')).toHaveAttribute('open');

    await group('Project').locator(':scope > summary').click();
    await expect(group('Project')).not.toHaveAttribute('open');
  });

  test('the API reference group starts with an Overview entry that leads to its index page', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    const api = page.locator('#starlight__sidebar details').filter({ has: page.locator(':scope > summary', { hasText: 'API reference' }) }).first();
    await api.locator(':scope > summary').click();
    const overview = api.locator(':scope > ul > li').first().getByRole('link');
    await expect(overview).toHaveText('Overview');
    await overview.click();
    await expect(page).toHaveURL(/\/api\/$/);
    await expect(page.locator('#starlight__sidebar a[aria-current="page"]').first()).toHaveText('Overview');
  });

  test('the links that leave Starlight’s pages open the playground, the notebook and the sync demo in the same tab', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    for (const [name, path] of [
      ['Playground', '/playground/'],
      ['Try it in your browser', '/try/'],
      ['Sync demo', '/sync-demo/'],
    ] as const) {
      const link = page.locator('#starlight__sidebar').getByRole('link', { name, exact: true });
      await expect(link).toHaveAttribute('href', path);
      await expect(link).toHaveAttribute('target', '_self');
    }
  });
});

test.describe('page furniture', () => {
  test('the table of contents jumps to a section and marks it as current', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    const toc = page.locator('starlight-toc');
    const entries = toc.locator('a[href^="#"]:not([href="#_top"])');
    // Not the last section: a short one near the end of the page cannot scroll to the top, so it never becomes current.
    const entry = entries.nth(1);
    const hash = (await entry.getAttribute('href'))!;
    await entry.click();
    await expect(page).toHaveURL(new RegExp(`${hash}$`));
    await expect(page.locator(hash)).toBeInViewport();
    await expect(toc.locator(`a[href="${hash}"]`)).toHaveAttribute('aria-current', 'true');

    await toc.locator('a[href="#_top"]').click();
    await expect(page.locator('h1#_top')).toBeInViewport();
  });

  test('next and previous move through the guides in order', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    await page.locator('.pagination-links a[rel="next"]').click();
    await expect(page).toHaveURL(/\/guide\/five-minute-tour\/$/);
    await page.locator('.pagination-links a[rel="prev"]').click();
    await expect(page).toHaveURL(/\/guide\/getting-started\/$/);
  });

  test('the skip link is the first stop for the keyboard and lands on the content', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#_top$/);
  });

  test('the edit link points at the page’s source on GitHub', async ({ page }) => {
    await page.goto('/guide/getting-started/');
    await ready(page);
    await expect(page.getByRole('link', { name: 'Edit page' })).toHaveAttribute('href', /^https:\/\/github\.com\/typedblite\/typedblite\/edit\/main\/.+\.md$/);
  });

  test('a diagram is drawn, and drawn again in the other theme', async ({ page }) => {
    await page.goto('/project/architecture/');
    await ready(page);
    const diagram = page.locator('pre.mermaid').first();
    await expect(diagram.locator('svg')).toBeVisible();
    const before = await diagram.locator('svg').evaluate((svg) => svg.outerHTML);
    await page.locator('header starlight-theme-select select').selectOption('dark');
    await expect.poll(() => diagram.locator('svg').evaluate((svg) => svg.outerHTML)).not.toBe(before);
    await expect(diagram.locator('svg')).toBeVisible();
  });

  test('the news page lists the articles and opens one', async ({ page }) => {
    await page.goto('/news/');
    await ready(page);
    const article = page.locator('main').getByRole('link', { name: /TypeDBLite is shipping/i }).first();
    await article.click();
    await expect(page).toHaveURL(/\/news\/typedblite-is-shipping\/$/);
  });
});

test.describe('routing', () => {
  test('a missing page is the site’s 404 page, and its search works', async ({ page, problems }) => {
    problems.allow(/404: .*\/no-such-page/);
    problems.allow(/console: Failed to load resource: the server responded with a status of 404/);
    const response = await page.goto('/no-such-page/');
    expect(response?.status()).toBe(404);
    await ready(page);
    await expect(page.locator('h1')).toHaveText('404');
    await expect(page.locator('main')).toContainText('Page not found');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible();
  });

  test('a folder without its slash is redirected to it', async ({ page }) => {
    await page.goto('/playground');
    await expect(page).toHaveURL(/\/playground\/$/);
  });
});
