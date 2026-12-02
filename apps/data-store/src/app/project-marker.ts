import {
  projectMarker,
  WorkspaceError,
  type ProjectMarker,
} from '@devx-micro/project-marker';

/** The marker directory used when nothing else is chosen: the one `mvp init` writes. */
export const DEFAULT_MARKER_DIRECTORY = '.mvp';

/** Names the marker directory, for a project made by a tool other than `mvp init`. */
export const MARKER_DIRECTORY_ENV = 'DATA_STORE_MARKER_DIR';

/**
 * What to tell someone standing outside a project, for the marker directory in use.
 *
 * 🔴 The default keeps `mvp init`, which is what a project here is made by. A project marked with
 * another directory was not made by `mvp`, so naming it would send the reader to the wrong tool.
 */
export const hintFor = (directory: string): string =>
  directory === DEFAULT_MARKER_DIRECTORY
    ? 'Run `mvp init` in the project root to create one.'
    : `Create ${directory}/project.json in the project root, containing {"version":1,"project":"<name>"}.`;

/**
 * The project `data-store` serves: the generic `@devx-micro/project-marker` bound to one directory.
 *
 * 🔴 **The app owns the marker, the stores do not.** Both stores take an explicit `storagePath`, so
 * neither library knows which tool's project it is in. This app finds the project, then hands each
 * store its own directory beneath the marker: `<root>/<directory>/document-store` and
 * `<root>/<directory>/graph-store` (ADR-017 D3).
 *
 * 🔴 **The directory is chosen once per run, not per call, and never defaults silently past a bad
 * value.** The order is the `directory` argument, then `DATA_STORE_MARKER_DIR`, then `.mvp`. An empty
 * value counts as absent. A value the marker package refuses (a path, `..`, whitespace) is reported
 * as a `WorkspaceError` naming the source, because the package's own `TypeError` would reach the user
 * as a stack trace that never mentions which setting was wrong.
 *
 * Two tools that share a marker directory accept each other's projects, which is why the package has
 * no default of its own. Setting this is how a project made by another tool is opened on purpose.
 */
export function markerFor(
  directory?: string,
  env: NodeJS.ProcessEnv = process.env,
): ProjectMarker {
  const fromEnv = env[MARKER_DIRECTORY_ENV];
  const chosen =
    directory || fromEnv || DEFAULT_MARKER_DIRECTORY;
  const source = directory
    ? 'the markerDirectory option'
    : fromEnv
      ? MARKER_DIRECTORY_ENV
      : 'the default';
  try {
    return projectMarker({ directory: chosen, hint: hintFor(chosen) });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new WorkspaceError(
        `Invalid marker directory ${JSON.stringify(chosen)} (from ${source}): ${error.message}`,
      );
    }
    throw error;
  }
}

export { WorkspaceError, type Workspace } from '@devx-micro/project-marker';
