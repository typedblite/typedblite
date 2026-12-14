import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath } from '@vscode/test-electron';

/**
 * Once per run (Playwright's global setup): download the pinned VS Code and install the packaged extensions into an
 * extensions folder of their own, the way a user installs a `.vsix`. Each test then starts that VS Code on a fresh copy
 * of the workspace with a fresh user-data folder (`smoke/vscode.ts`).
 *
 * The version is the e2e's (`e2e/run.ts`, VSCODE_VERSION), for the same reason: the tests read what the editor draws,
 * and an unpinned editor would move under them. `TYPEQLITE_E2E_VSCODE` overrides it for one run, as it does there.
 */
export const VSCODE_VERSION = '1.149.0';

export const APP = resolve(fileURLToPath(new URL('..', import.meta.url)));
/** Everything a run installs or writes, kept beside the results and replaced by the next run. */
export const INSTALL = join(APP, 'smoke-results', '.install');

interface Manifest {
  publisher: string;
  name: string;
  version: string;
}
const manifestOf = (dir: string): Manifest => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest;
const packaged = (dir: string): string => {
  const { name, version } = manifestOf(dir);
  return join(APP, 'dist', `${name}-${version}.vsix`);
};

export default async function install(): Promise<void> {
  // Run from a VS Code terminal, this process carries that editor's environment: `ELECTRON_RUN_AS_NODE` would start the
  // downloaded VS Code as plain Node, and `VSCODE_*` would point it at the host editor's sockets.
  for (const name of Object.keys(process.env)) {
    if (name === 'ELECTRON_RUN_AS_NODE' || name.startsWith('VSCODE_')) delete process.env[name];
  }
  const version = process.env['TYPEQLITE_E2E_VSCODE'] || VSCODE_VERSION;
  const executable = await downloadAndUnzipVSCode({ version, cachePath: join(APP, '.vscode-test') });

  rmSync(INSTALL, { recursive: true, force: true });
  const extensions = join(INSTALL, 'extensions');
  const userData = join(INSTALL, 'install-user-data');
  mkdirSync(extensions, { recursive: true });
  const [cli, ...cliArgs] = resolveCliArgsFromVSCodeExecutablePath(executable);
  // The extension under test, then the Theme Bridge beside it, as `nx e2e --packaged` installs them.
  for (const vsix of [packaged(APP), packaged(join(APP, 'theme-bridge'))]) {
    if (!existsSync(vsix)) throw new Error(`No package at ${vsix}: run \`npm exec nx -- run typeqlite-vscode:package\` first.`);
    const installed = spawnSync(
      cli!,
      [...cliArgs.filter((arg) => !arg.startsWith('--extensions-dir') && !arg.startsWith('--user-data-dir')), `--extensions-dir=${extensions}`, `--user-data-dir=${userData}`, '--install-extension', vsix],
      { encoding: 'utf8', shell: process.platform === 'win32', env: { ...process.env, DONT_PROMPT_WSL_INSTALL: '1' } },
    );
    if (installed.status !== 0) throw new Error(`Installing ${vsix} failed:\n${installed.stdout}\n${installed.stderr}`);
  }
  const main = manifestOf(APP);
  if (!existsSync(join(extensions, `${main.publisher}.${main.name}-${main.version}`, 'out/language-server/main.cjs'))) {
    throw new Error(`${main.name} ${main.version} did not install into ${extensions}.`);
  }
  process.env['TYPEQLITE_SMOKE_VSCODE'] = executable;
  process.env['TYPEQLITE_SMOKE_EXTENSIONS'] = extensions;
}
