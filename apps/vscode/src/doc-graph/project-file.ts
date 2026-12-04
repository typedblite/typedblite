import { isAbsolute, join, relative, resolve, sep } from 'node:path';

/**
 * The file behind a document, resolved inside the project and nowhere else (feature invariant 4). Pure.
 *
 * 🔴 **Nothing is read outside the project, whatever the store says.** A document's `path` is data the store keeps and never reads, so it
 * is not trusted here: a path that is absolute (POSIX, a Windows drive, a UNC share), that climbs out with `..`, that is empty or that
 * holds a NUL is refused, and so is one that only *resolves* outside the root once it is joined. The answer is the path to open, or
 * nothing.
 */
export function projectFile(root: string, path: string): string | undefined {
  if (path === '' || path.includes('\0')) return undefined;
  // A Windows path is not absolute to a POSIX `isAbsolute`, so every form is looked for by hand, whatever machine this runs on.
  if (/^[\\/]/.test(path) || /^[A-Za-z]:/.test(path) || isAbsolute(path)) return undefined;
  const parts = path.split(/[\\/]+/);
  if (parts.includes('..')) return undefined;
  const base = resolve(root);
  const target = resolve(join(base, ...parts));
  const inside = relative(base, target);
  return inside === '' || inside.startsWith('..') || isAbsolute(inside) || inside.split(sep).includes('..') ? undefined : target;
}
