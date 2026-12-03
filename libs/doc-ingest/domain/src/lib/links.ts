/** One inline link to a Markdown file, before it is resolved. */
export interface Link {
  /** The target with its fragment dropped and `%20` decoded, as written otherwise: `../adr-001.md`, relative to the file. */
  readonly target: string;
  /** The link text, as written. */
  readonly text: string;
  /** The 1-based line in the file. */
  readonly line: number;
}

const LINK = /\[((?:[^\]\[]|\[[^\]]*\])*)\]\(\s*(?:<([^>\n]*)>|([^\s()<>]*(?:\([^\s()]*\)[^\s()<>]*)*))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;

/**
 * The inline links to `.md` files in a document's text (ADR-016 D7): `[text](target.md#fragment)`, with an optional `"title"`
 * after the target, an angle-bracketed target, and `%20` decoded. `firstLine` is the 1-based line of the text's first line.
 *
 * **Not links:** an external URL (`https:`, `mailto:`, `//host`), an anchor alone (`#section`), an image (`![alt](x.md)`),
 * a target that is not a Markdown file, anything inside a fenced code block, and anything inside an inline code span. This
 * repository's own ADR-016 writes `[text](target.md)` as an example in backticks, which must not draw an edge. A reference-style
 * link (`[text][ref]`) is not read: see the phase summary.
 */
export function linksOf(text: string, firstLine = 1): Link[] {
  const links: Link[] = [];
  let fence: { char: string; length: number } | undefined;

  text.split('\n').forEach((line, index) => {
    const opening = /^[ ]{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (opening && opening[0] === fence.char && opening.length >= fence.length && /^[ ]{0,3}[`~]+[ \t]*$/.test(line)) fence = undefined;
      return;
    }
    if (opening) {
      fence = { char: opening[0] as string, length: opening.length };
      return;
    }

    const visible = blankCodeSpans(line);
    for (const match of visible.matchAll(LINK)) {
      if (match.index > 0 && visible[match.index - 1] === '!') continue;
      const target = markdownTarget((match[2] ?? match[3] ?? '').trim());
      if (target !== undefined) links.push({ target, text: match[1] as string, line: firstLine + index });
    }
  });
  return links;
}

/** The target of a link to a Markdown file, or `undefined` for one that is not. */
function markdownTarget(raw: string): string | undefined {
  if (raw === '' || raw.startsWith('#') || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(raw)) return undefined;
  const path = raw.replace(/[?#].*$/, '');
  if (!/\.md$/i.test(path)) return undefined;
  try {
    return decodeURIComponent(path);
  } catch {
    return path.replace(/%20/g, ' ');
  }
}

/** The line with every inline code span replaced by spaces of the same length, so positions and text outside spans are kept. */
function blankCodeSpans(line: string): string {
  return line.replace(/(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, (span) => ' '.repeat(span.length));
}
