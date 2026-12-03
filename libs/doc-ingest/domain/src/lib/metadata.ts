import { parseHeaderBlock } from './header-block.js';
import { splitFrontMatter } from './front-matter.js';
import type { Problem } from './problems.js';
import { parseFrontMatter, type FrontMatterEntry } from './yaml-subset.js';

export type MetadataSource = 'front-matter' | 'header-block' | 'none';

export interface Metadata {
  /** The whole file, normalised (no BOM, LF endings): what is stored as the document's body. */
  readonly text: string;
  /** What follows the front matter, or the whole text when there is none: where the title and the links are found. */
  readonly rest: string;
  /** The 1-based line of the first line of `rest`, so a link's line is the line in the file. */
  readonly restFirstLine: number;
  readonly entries: readonly FrontMatterEntry[];
  readonly source: MetadataSource;
  readonly problems: readonly Problem[];
}

/**
 * Where a document's metadata comes from, in the order ADR-016 D3 sets: its front matter if it has any, the header block only
 * when it has **none**, and nothing otherwise. A file whose front matter is malformed still has a body, a title and links, so it
 * is extracted from; it only has no facets, and one problem says why.
 */
export function readMetadata(markdown: string, file: string): Metadata {
  const split = splitFrontMatter(markdown, file);
  const base = { text: split.text, rest: split.rest, restFirstLine: split.restFirstLine };

  if (split.block) {
    const parsed = parseFrontMatter(split.block.lines, split.block.firstLine, file);
    return { ...base, entries: parsed.entries, source: 'front-matter', problems: parsed.problem ? [parsed.problem] : [] };
  }
  const entries = parseHeaderBlock(split.text.split('\n'));
  return { ...base, entries, source: entries.length > 0 ? 'header-block' : 'none', problems: split.problems };
}
