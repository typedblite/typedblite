import type { Problem } from './problems.js';

/**
 * 🔴 **The text is normalised before anything reads it:** a leading byte-order mark is dropped, and `\r\n` and a lone `\r` become
 * `\n`. This repository's own checkouts are LF on every platform (`.gitattributes`), but a project the ingest runs on may not be,
 * and a document's revision is a hash of its content, so the same file must not be two revisions on two operating systems.
 */
export function normaliseText(markdown: string): string {
  const withoutBom = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  return withoutBom.replace(/\r\n?/g, '\n');
}

/** The lines between the two fences, and where the first of them is in the file. */
export interface FrontMatterBlock {
  readonly lines: readonly string[];
  /** The 1-based line number of `lines[0]`. */
  readonly firstLine: number;
}

export interface SplitFrontMatter {
  /** The whole file, normalised: this is what is stored as the document's body. */
  readonly text: string;
  /** Present only when the file opens with a fenced block that closes. */
  readonly block?: FrontMatterBlock;
  /** Everything after the closing fence, or the whole text when there is no block. */
  readonly rest: string;
  /** The 1-based line number of the first line of `rest`. */
  readonly restFirstLine: number;
  readonly problems: readonly Problem[];
}

const FENCE = /^---[ \t]*$/;
const CLOSE = /^(---|\.\.\.)[ \t]*$/;

/**
 * Split off the **leading** front matter: the block between a `---` on line 1 and the next `---` (or `...`).
 *
 * Only line 1 can open it. A `---` anywhere else is a thematic break in the prose, never front matter, and a blank line before the
 * opening fence means the file has none. A block that never closes is a named problem and the file is read as having none, so the
 * text is not swallowed whole into a block.
 */
export function splitFrontMatter(markdown: string, file: string): SplitFrontMatter {
  const text = normaliseText(markdown);
  const lines = text.split('\n');
  if (!FENCE.test(lines[0] ?? '')) return { text, rest: text, restFirstLine: 1, problems: [] };

  const close = lines.findIndex((line, index) => index > 0 && CLOSE.test(line));
  if (close === -1) {
    return {
      text,
      rest: text,
      restFirstLine: 1,
      problems: [
        {
          type: 'malformed-front-matter',
          file,
          line: 1,
          detail: 'the front matter opened on line 1 is never closed: it needs a closing --- line',
        },
      ],
    };
  }
  return {
    text,
    block: { lines: lines.slice(1, close), firstLine: 2 },
    rest: lines.slice(close + 1).join('\n'),
    restFirstLine: close + 2,
    problems: [],
  };
}
