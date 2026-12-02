import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Writable } from 'node:stream';

import { CommandUsageError } from './init.js';
import { markerFor, WorkspaceError } from './project-marker.js';

export interface StatusOptions {
  /** Where to start looking. Falls back to `DATA_STORE_ROOT`, then the working directory, as every operation does. */
  readonly directory?: string;
  readonly markerDirectory?: string;
}

export type ProjectStatus =
  | {
      readonly initialised: true;
      readonly root: string;
      readonly project: string;
      readonly markerVersion: number;
      readonly markerFile: string;
      /**
       * Whether each store's file exists. 🔴 Both are created together by the first command other than `init` or
       * `status` to run in the project, even `--help` or a query, because the app opens both stores at start-up. So
       * the two are always equal in practice, and this says whether any such command has run, not which store was used.
       */
      readonly stores: { readonly document: boolean; readonly graph: boolean };
    }
  | {
      readonly initialised: false;
      readonly directory: string;
      /** Why: no marker above this directory, or one that is damaged. The marker package's own words. */
      readonly problem: string;
    };

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

/**
 * Whether a directory is a project, and which.
 *
 * 🔴 **It asks the question the operations ask, through the same lookup.** `findWorkspace` is what resolves a
 * project for every other command, so `status` cannot say "this is the project" about a directory an operation
 * would resolve differently. It does not walk the tree itself.
 *
 * 🔴 **An absent marker and a damaged one are both "not initialised".** The marker package reports both as one
 * error code, and what differs is its message, which is passed on as `problem`. Reading a damaged marker as
 * "absent" is what would let a search step past a real project, and this reports it instead.
 */
export async function projectStatus(options: StatusOptions = {}): Promise<ProjectStatus> {
  const start = resolve(options.directory ?? (process.env['DATA_STORE_ROOT'] || process.cwd()));
  if (!(await stat(start).then((entry) => entry.isDirectory(), () => false))) {
    throw new CommandUsageError(`'${start}' is not an existing directory.`);
  }

  const marker = markerFor(options.markerDirectory);
  try {
    const workspace = await marker.findWorkspace(start);
    return {
      initialised: true,
      root: workspace.root,
      project: workspace.marker.project,
      markerVersion: workspace.marker.version,
      markerFile: marker.markerPathOf(workspace.root),
      stores: {
        document: await exists(marker.appStatePathOf(workspace.root, 'document-store')),
        graph: await exists(marker.appStatePathOf(workspace.root, 'graph-store')),
      },
    };
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return { initialised: false, directory: start, problem: error.message };
    }
    throw error;
  }
}

/** `[directory]`. Anything else is refused by name. */
export function parseStatusArguments(argv: readonly string[]): StatusOptions {
  let directory: string | undefined;
  for (const argument of argv) {
    if (argument.startsWith('-')) {
      throw new CommandUsageError(`Unknown option '${argument}'. Usage: data-store status [directory]`);
    }
    if (directory !== undefined) {
      throw new CommandUsageError(`Only one directory can be checked, and '${argument}' is a second.`);
    }
    directory = argument;
  }
  return directory === undefined ? {} : { directory };
}

/**
 * The command: one JSON line on stdout either way. Exit 0 for a project and 1 for none, so a script can write
 * `data-store status || data-store init`; 2 for a usage error.
 */
export async function runStatus(argv: readonly string[], out: Writable, err: Writable, markerDirectory?: string): Promise<number> {
  try {
    const status = await projectStatus({ ...parseStatusArguments(argv), ...(markerDirectory ? { markerDirectory } : {}) });
    out.write(`${JSON.stringify(status)}\n`);
    return status.initialised ? 0 : 1;
  } catch (error) {
    if (error instanceof CommandUsageError) {
      err.write(`data-store status: ${error.message}\n`);
      return 2;
    }
    if (error instanceof WorkspaceError) {
      err.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}
