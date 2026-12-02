import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import type { Writable } from 'node:stream';

import { markerFor, WorkspaceError } from './project-marker.js';

/**
 * What `init` leaves beside the marker. 🔴 The stores are SQLite files beneath the marker directory, and a
 * binary database is not something to commit by accident, while `project.json` is what makes a checkout a
 * project and is meant to be tracked. The rule lives in the marker directory's own `.gitignore`, so `init`
 * edits nothing outside the directory it owns.
 */
const MARKER_GITIGNORE = '# The stores are local data. The marker is what makes this directory a project.\n*\n!.gitignore\n!project.json\n';

export interface InitOptions {
  readonly directory?: string;
  readonly project?: string;
  readonly markerDirectory?: string;
}

export interface InitResult {
  readonly root: string;
  readonly project: string;
  readonly markerFile: string;
  /** False when the marker was already there, which `init` leaves exactly as it is. */
  readonly created: boolean;
  /** True when `init` wrote the marker directory's `.gitignore`; an existing one is never touched. */
  readonly gitignoreWritten: boolean;
}

/** A command was used wrongly: reported as usage, exit 2, not as a failure of the tool. */
export class CommandUsageError extends Error {}

/**
 * Marks a directory as a project, so every other operation can find its stores.
 *
 * 🔴 **Idempotent, and never a rewrite.** An existing marker comes back unchanged with `created: false`, even
 * when `--project` differs: the name is free text a person may have edited, and replacing it would make a
 * command that looks safe destructive. A damaged marker is refused rather than repaired.
 *
 * 🔴 **The directory is resolved before anything is named from it.** `basename('.')` is `'.'`, so
 * `init .` would otherwise name the project `.`.
 *
 * 🔴 **It does not create the directory it marks.** A typo such as `init ~/projcts/app` should fail, not
 * quietly build a tree and mark it.
 */
export async function initProject(options: InitOptions = {}): Promise<InitResult> {
  const root = resolve(options.directory ?? process.cwd());
  const isDirectory = await stat(root).then(
    (entry) => entry.isDirectory(),
    () => false,
  );
  if (!isDirectory) throw new CommandUsageError(`'${root}' is not an existing directory.`);

  const marker = markerFor(options.markerDirectory);
  // The package refuses a name holding whitespace or a colon, and a directory's own name may. Say what to do.
  const project = options.project ?? basename(root);
  let written;
  try {
    written = await marker.writeMarker(root, project);
  } catch (error) {
    if (error instanceof WorkspaceError && !options.project && error.code === 'invalid-project-name') {
      throw new CommandUsageError(`${error.message}\nName the project yourself: data-store init --project <name>`);
    }
    throw error;
  }

  const ignorePath = join(marker.markerDirectoryOf(root), '.gitignore');
  const hasIgnore = await readFile(ignorePath).then(
    () => true,
    () => false,
  );
  if (!hasIgnore) await writeFile(ignorePath, MARKER_GITIGNORE, { flag: 'wx' });

  return {
    root,
    project: written.workspace.marker.project,
    markerFile: marker.markerPathOf(root),
    created: written.created,
    gitignoreWritten: !hasIgnore,
  };
}

/** `[directory] [--project <name>]`. Anything else is refused by name, so a typo cannot be taken for a path. */
export function parseInitArguments(argv: readonly string[]): InitOptions {
  let directory: string | undefined;
  let project: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!;
    if (argument === '--project') {
      const value = argv[(index += 1)];
      if (!value || value.startsWith('--')) throw new CommandUsageError('--project needs a name.');
      if (project !== undefined) throw new CommandUsageError('--project was given twice.');
      project = value;
    } else if (argument.startsWith('-')) {
      throw new CommandUsageError(`Unknown option '${argument}'. Usage: data-store init [directory] [--project <name>]`);
    } else if (directory !== undefined) {
      throw new CommandUsageError(`Only one directory can be initialised, and '${argument}' is a second.`);
    } else {
      directory = argument;
    }
  }
  return { ...(directory === undefined ? {} : { directory }), ...(project === undefined ? {} : { project }) };
}

/** The command: prints the result as one JSON line, or the problem on stderr. Returns the exit code. */
export async function runInit(argv: readonly string[], out: Writable, err: Writable, markerDirectory?: string): Promise<number> {
  try {
    const result = await initProject({ ...parseInitArguments(argv), ...(markerDirectory ? { markerDirectory } : {}) });
    out.write(`${JSON.stringify(result)}\n`);
    return 0;
  } catch (error) {
    if (error instanceof CommandUsageError) {
      err.write(`data-store init: ${error.message}\n`);
      return 2;
    }
    if (error instanceof WorkspaceError) {
      err.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

