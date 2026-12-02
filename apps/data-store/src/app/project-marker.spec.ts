import { describe, expect, it } from 'vitest';
import { join } from 'node:path';

import {
  DEFAULT_MARKER_DIRECTORY,
  MARKER_DIRECTORY_ENV,
  WorkspaceError,
  hintFor,
  markerFor,
} from './project-marker.js';

describe('markerFor', () => {
  it('defaults to .mvp', () => {
    expect(markerFor(undefined, {}).directory).toBe(DEFAULT_MARKER_DIRECTORY);
  });

  it('takes the directory from the environment', () => {
    expect(markerFor(undefined, { [MARKER_DIRECTORY_ENV]: '.acme' }).directory).toBe('.acme');
  });

  it('prefers the argument to the environment', () => {
    expect(markerFor('.arg', { [MARKER_DIRECTORY_ENV]: '.env' }).directory).toBe('.arg');
  });

  it('treats an empty environment value as absent', () => {
    expect(markerFor(undefined, { [MARKER_DIRECTORY_ENV]: '' }).directory).toBe('.mvp');
  });

  it('keeps the stores beneath the chosen directory', () => {
    const marker = markerFor('.acme', {});
    // join, not a literal: the package builds the path with the host's separator.
    expect(marker.appStatePathOf('/p', 'graph-store')).toBe(join('/p', '.acme', 'graph-store'));
  });

  it.each(['a/b', '..', '.', ' x', 'x\\y'])(
    'refuses %j as a WorkspaceError naming where it came from, not a bare TypeError',
    (bad) => {
      expect(() => markerFor(undefined, { [MARKER_DIRECTORY_ENV]: bad })).toThrow(WorkspaceError);
      expect(() => markerFor(undefined, { [MARKER_DIRECTORY_ENV]: bad })).toThrow(
        MARKER_DIRECTORY_ENV,
      );
    },
  );

  it('sends the default to mvp init and any other directory to the file to create', () => {
    expect(hintFor('.mvp')).toContain('mvp init');
    expect(hintFor('.acme')).toContain('.acme/project.json');
    expect(hintFor('.acme')).not.toContain('mvp');
  });
});
