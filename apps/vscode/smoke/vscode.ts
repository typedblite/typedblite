import { accessSync, constants, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { _electron, test as base, expect, type ElectronApplication, type Frame, type Locator, type Page } from '@playwright/test';
import { APP, INSTALL } from './install';

/**
 * A real VS Code with the installed extension, driven as a person drives it: the keyboard, Quick Open, the command
 * palette, clicks in the editor, the side bar, the notebook and the webview panels. Each test has its own window on a
 * fresh copy of `e2e/workspace/` and a fresh user-data folder, so nothing one test does reaches the next.
 *
 * 🔴 VS Code needs a display: WSLg gives one on the development host; elsewhere run under `xvfb-run`.
 */

/** Settings that keep the window to what is under test: no welcome page, no chat, no update or telemetry prompts. */
const SETTINGS = {
  'workbench.startupEditor': 'none',
  'workbench.tips.enabled': false,
  'workbench.enableExperiments': false,
  'workbench.secondarySideBar.defaultVisibility': 'hidden',
  'chat.disableAIFeatures': true,
  'update.mode': 'none',
  'extensions.autoCheckUpdates': false,
  'extensions.autoUpdate': false,
  'extensions.ignoreRecommendations': true,
  'telemetry.telemetryLevel': 'off',
  'security.workspace.trust.enabled': false,
  'git.enabled': false,
  'editor.accessibilitySupport': 'off',
  'editor.minimap.enabled': false,
  'window.commandCenter': false,
  'window.restoreWindows': 'none',
  'workbench.colorTheme': 'Default Dark Modern',
};

export interface Workbench {
  readonly app: ElectronApplication;
  readonly window: Page;
  /** The folder the window has open: a fresh copy of `e2e/workspace/`. */
  readonly workspace: string;
}

async function launch(root: string, files: Record<string, string>): Promise<Workbench> {
  const executablePath = process.env['TYPEQLITE_SMOKE_VSCODE'];
  const extensions = process.env['TYPEQLITE_SMOKE_EXTENSIONS'];
  if (!executablePath || !extensions) throw new Error('The global setup (smoke/install.ts) did not run.');
  const workspace = join(root, 'workspace');
  const userData = join(root, 'user-data');
  cpSync(join(APP, 'e2e/workspace'), workspace, { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(workspace, path)), { recursive: true });
    writeFileSync(join(workspace, path), text);
  }
  mkdirSync(join(userData, 'User'), { recursive: true });
  writeFileSync(join(userData, 'User', 'settings.json'), JSON.stringify(SETTINGS, null, 2));

  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value === undefined || name === 'ELECTRON_RUN_AS_NODE' || name.startsWith('VSCODE_')) continue;
    env[name] = value;
  }
  // VS Code keeps its IPC socket in $XDG_RUNTIME_DIR; where that is missing (WSL without a systemd user session), it
  // stops on a dialog nobody sees. The same fix as e2e/run.ts.
  if (process.platform === 'linux') {
    let usable = false;
    try {
      accessSync(env['XDG_RUNTIME_DIR'] ?? '', constants.W_OK);
      usable = true;
    } catch {
      // not usable
    }
    if (!usable) {
      env['XDG_RUNTIME_DIR'] = join(root, 'runtime');
      mkdirSync(env['XDG_RUNTIME_DIR'], { mode: 0o700 });
    }
  }

  const app = await _electron.launch({
    executablePath,
    args: [
      workspace,
      `--extensions-dir=${extensions}`,
      `--user-data-dir=${userData}`,
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-telemetry',
      '--disable-updates',
      '--new-window',
    ],
    env,
    timeout: 60_000,
  });
  const window = await app.firstWindow();
  await window.waitForSelector('.monaco-workbench', { timeout: 60_000 });
  return { app, window, workspace };
}

export const test = base.extend<{ files: Record<string, string>; workbench: Workbench; window: Page }>({
  /** Files to add to the workspace copy before the window opens, by path within it. */
  files: [{}, { option: true }],
  workbench: async ({ files }, use, testInfo) => {
    const root = mkdtempSync(join(INSTALL, 'run-'));
    const workbench = await launch(root, files);
    try {
      await use(workbench);
    } finally {
      if (testInfo.status !== testInfo.expectedStatus) {
        await workbench.window.screenshot({ path: testInfo.outputPath('window.png') }).catch(() => undefined);
      }
      // A window with unsaved edits would ask whether to save them; hot exit (the default) keeps them instead, and a
      // window that still does not close is ended.
      const closed = await Promise.race([workbench.app.close().then(() => true, () => true), new Promise<boolean>((done) => setTimeout(() => done(false), 15_000))]);
      if (!closed) workbench.app.process().kill('SIGKILL');
      rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    }
  },
  window: async ({ workbench }, use) => use(workbench.window),
});

export { expect };

// ------------------------------------------------------------------------------------------------ driving the window

/** The modifier of the editor's shortcuts: Cmd on macOS, Ctrl elsewhere. */
export const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

/** Opens a workspace file by name with Quick Open (Ctrl+P), as a person does, and waits for its editor. */
export async function quickOpen(window: Page, file: string): Promise<void> {
  await window.keyboard.press(`${MOD}+p`);
  const input = window.locator('.quick-input-widget input');
  await expect(input).toBeVisible();
  await input.fill(file);
  await expect(window.locator('.quick-input-widget .monaco-list-row').first()).toContainText(file);
  await window.keyboard.press('Enter');
  await expect(window.locator('.tabs-container .tab.active')).toContainText(file);
  // A text editor draws its lines a moment after its tab appears; a notebook has no editor of its own to wait for.
  if (!/\.tql\.md$/.test(file)) await expect(editor(window).locator('.view-line').first()).toBeVisible();
}

/** Picks an item in the open quick pick by its label. */
export async function pick(window: Page, label: string | RegExp): Promise<void> {
  const row = window.locator('.quick-input-widget .monaco-list-row', { hasText: label }).first();
  await expect(row).toBeVisible();
  await row.click();
}

/** A status bar item by its text. */
export const statusItem = (window: Page, text: string | RegExp): Locator => window.locator('.statusbar-item', { hasText: text }).first();

/** Runs a command from the command palette (Ctrl+Shift+P) by its title. */
export async function command(window: Page, title: string): Promise<void> {
  await window.keyboard.press(`${MOD}+Shift+p`);
  const input = window.locator('.quick-input-widget input');
  await expect(input).toBeVisible();
  await input.fill(`>${title}`);
  const row = window.locator('.quick-input-widget .monaco-list-row', { hasText: title }).first();
  await expect(row).toBeVisible();
  await row.click();
}

/** The active text editor (not a notebook cell). */
export const editor = (window: Page): Locator => window.locator('.editor-group-container.active .monaco-editor[data-uri^="file:"]').first();

/** The cursor position in the status bar ("Ln 3, Col 7", and the selection after it, if any). */
export const cursor = (window: Page): Locator => window.locator('[id="status.editor.selection"]');

/** Format Document, whose key differs by platform. */
export const FORMAT = process.platform === 'linux' ? 'Control+Shift+i' : 'Shift+Alt+f';

/** Go Back, whose key differs by platform. */
export const GO_BACK = process.platform === 'darwin' ? 'Control+Minus' : process.platform === 'win32' ? 'Alt+ArrowLeft' : 'Control+Alt+Minus';

/** Puts the cursor at the start of the first line holding `text`, by clicking that line, then Home. */
export async function clickLine(window: Page, text: string): Promise<void> {
  const line = editor(window).locator('.view-line', { hasText: text }).first();
  await line.click();
  await window.keyboard.press('Home');
}

/** The text of the active editor's visible lines. */
export async function visibleText(window: Page): Promise<string> {
  return (await editor(window).locator('.view-lines').innerText()).replace(/\u00a0/g, ' ');
}

/**
 * The frame of the webview whose page holds `selector`, once one does. VS Code nests a webview's page in two iframes
 * (`iframe.webview` → `#active-frame`) and keeps hidden panels in the DOM, so the panel is found by what it shows.
 */
export async function webview(window: Page, selector: string, timeout = 60_000): Promise<Frame> {
  const deadline = Date.now() + timeout;
  for (;;) {
    for (const frame of window.frames()) {
      if (!frame.url().startsWith('vscode-webview://')) continue;
      if (await frame.locator(selector).first().isVisible().catch(() => false)) return frame;
    }
    if (Date.now() > deadline) throw new Error(`no visible webview shows ${selector}`);
    await window.waitForTimeout(250);
  }
}
