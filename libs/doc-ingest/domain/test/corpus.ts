import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { extractDocument, resolveEdges, type Edge, type Extraction, type Problem } from '../src/index.js';

/** Every Markdown file under `root` (or its `under` folder), as a project-relative path with forward slashes, sorted. */
export function markdownFiles(root: string, under = ''): string[] {
  const out: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.md')) out.push(relative(root, full).split(sep).join('/'));
    }
  };
  walk(join(root, under));
  return out.sort();
}

export interface Swept {
  readonly extractions: readonly Extraction[];
  readonly edges: readonly Edge[];
  /** Every problem: those from extraction, then those from resolving edges. */
  readonly problems: readonly Problem[];
}

/** Extract every file under `root` and resolve each one's edges against all the others. Reads files; the library never does. */
export function sweep(
  root: string,
  namespace = 'corpus',
  transform: (markdown: string, path: string) => string = (text) => text,
  under = '',
): Swept {
  const extractions = markdownFiles(root, under).map((path) =>
    extractDocument({ path, markdown: transform(readFileSync(join(root, path), 'utf8'), path), namespace }),
  );
  const known = extractions.map(({ document }) => ({ documentId: document.documentId, path: document.path }));
  const edges: Edge[] = [];
  const problems: Problem[] = extractions.flatMap((extraction) => extraction.problems);
  for (const extraction of extractions) {
    const resolved = resolveEdges(extraction, known);
    edges.push(...resolved.edges);
    problems.push(...resolved.problems);
  }
  return { extractions, edges, problems };
}
