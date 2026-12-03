import type { Link } from './links.js';
import type { Problem } from './problems.js';
import type { KnownDocument } from './resolve-reference.js';

export type LinkResolution =
  | { readonly status: 'resolved'; readonly documentId: string }
  /** The link points at the file it is in: no edge, and not a problem. */
  | { readonly status: 'self' }
  /** The path the target names, normalised against the file, and why it is not a document. */
  | { readonly status: 'unresolved'; readonly path: string | undefined; readonly reason: 'outside-project' | 'no-such-document' };

/**
 * The project-relative path a link's target names, normalised against the path of the file it is written in (`..` and `.`
 * collapsed, forward slashes). `undefined` when the target climbs out of the project root.
 */
export function targetPath(filePath: string, target: string): string | undefined {
  const parts = filePath.split('/').slice(0, -1);
  for (const segment of target.replace(/\\/g, '/').split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (parts.length === 0) return undefined;
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join('/');
}

/**
 * Resolve a link by its path against the known documents (ADR-016 D7). A target that leaves the project root, or whose path is
 * no known document, is unresolved and draws no edge; so is a link to the file itself, which is `self`. An absolute target
 * (`/docs/a.md`) is read from the project root.
 */
export function resolveLink(link: Link, filePath: string, known: readonly KnownDocument[], selfId: string): LinkResolution {
  const path = link.target.startsWith('/') ? targetPath('', link.target) : targetPath(filePath, link.target);
  if (path === undefined) return { status: 'unresolved', path, reason: 'outside-project' };
  const match = known.find((document) => document.path === path);
  if (!match) return { status: 'unresolved', path, reason: 'no-such-document' };
  return match.documentId === selfId ? { status: 'self' } : { status: 'resolved', documentId: match.documentId };
}

/** The problem an unresolved link is reported as, or `undefined` when there is nothing to report. */
export function linkProblem(link: Link, resolution: LinkResolution, file: string): Problem | undefined {
  if (resolution.status !== 'unresolved') return undefined;
  const why =
    resolution.reason === 'outside-project'
      ? 'leaves the project root'
      : `names ${resolution.path}, which is not a known document`;
  return { type: 'unresolved-link', file, line: link.line, detail: `the link to "${link.target}" ${why}, so it draws no edge` };
}
