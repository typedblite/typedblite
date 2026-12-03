/**
 * A project-relative path as stored: forward slashes on every platform, no leading `./`, no doubled or trailing slash.
 * A Windows path in gives the same document out. Throws on a path it cannot identify (empty), as the one input error.
 */
export function normalisePath(path: string): string {
  const normalised = path
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/\/$/, '');
  if (normalised === '' || normalised === '.') throw new Error('A document needs a path.');
  return normalised;
}

export const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
