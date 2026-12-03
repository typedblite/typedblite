import { DOCUMENT_KINDS, type DocumentKind } from '@typedblite/document-store-domain';

import { baseName } from './path.js';
import type { Problem } from './problems.js';
import type { FrontMatterEntry } from './yaml-subset.js';

/**
 * The kind a path implies (ADR-016 D5). **Every directory check runs before any filename check**, so a memory about an ADR,
 * named `adr-052-…`, is a memory and never an ADR. `path` is project-relative with forward slashes.
 */
export function kindFromPath(path: string): DocumentKind {
  if (/(^|\/)docs\/memor(ies|y)\//.test(path)) return 'memory';
  if (/(^|\/)docs\/standards\//.test(path)) return 'standard';
  if (/(^|\/)docs\/content\//.test(path)) return 'content';

  const name = baseName(path);
  if (/^adr-\d+/i.test(name)) return 'adr';
  if (name === 'VISION.md') return 'vision';
  if (name.endsWith('.initiative.md')) return 'initiative';
  if (name.endsWith('.feature.md')) return 'feature';
  if (name === 'checklist.md') return 'checklist';
  if (name === 'summary.md') return 'summary';
  return 'note';
}

export interface ResolvedKind {
  readonly kind: DocumentKind;
  readonly problems: readonly Problem[];
}

/**
 * A front-matter `kind` that is one of the store's wins. One that is not is a named problem and the path rule is used, so the
 * document is still ingested and the author is told. The comparison ignores case and surrounding space.
 */
export function kindOf(entries: readonly FrontMatterEntry[], path: string): ResolvedKind {
  const declared = entries.find((entry) => entry.key === 'kind');
  const value = declared?.values[0]?.trim().toLowerCase();
  if (declared && value) {
    const known = DOCUMENT_KINDS.find((kind) => kind === value);
    if (known) return { kind: known, problems: [] };
    return {
      kind: kindFromPath(path),
      problems: [
        {
          type: 'unknown-kind',
          file: path,
          line: declared.line,
          detail: `kind "${value}" is not one of ${DOCUMENT_KINDS.join(', ')}; the path rule was used`,
        },
      ],
    };
  }
  return { kind: kindFromPath(path), problems: [] };
}
