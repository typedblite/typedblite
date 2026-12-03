import type { FrontMatterEntry } from './yaml-subset.js';

const LABEL = /^[-*][ \t]+\*\*([^*:\n]+):\*\*[ \t]*(.*)$/;
const END_OF_HEADER = /^(##[ \t]|(---+|\*\*\*+|___+)[ \t]*$|```|~~~)/;

/**
 * The fallback for a file with **no front matter** (ADR-016 D3): the older documents say who and when in a header block, a `# `
 * title followed by `- **Label:** value` lines, and this reads those as `label: value` entries.
 *
 * 🔴 It is as narrow as it can be made. The file must **open** with its H1, the block ends at the first `## ` heading, rule or
 * code fence, and nothing after that is ever read, so a bulleted `**Status:**` further down the page, in a table of examples or in
 * a quoted snippet, is never taken as the document's claim. A value that wraps onto indented lines is joined with single spaces.
 * The label becomes the key, lower-cased with spaces as hyphens (`Decision owners` → `decision-owners`), and the value is its
 * text as written, with whitespace collapsed: it is not interpreted.
 */
export function parseHeaderBlock(lines: readonly string[], firstLine = 1): FrontMatterEntry[] {
  let at = lines.findIndex((line) => line.trim() !== '');
  if (at === -1 || !/^#[ \t]+\S/.test(lines[at] as string)) return [];
  at++;

  const entries: FrontMatterEntry[] = [];
  let current: { key: string; text: string; line: number } | undefined;
  const flush = () => {
    if (current) entries.push({ key: current.key, values: current.text === '' ? [] : [current.text], line: current.line });
    current = undefined;
  };

  for (; at < lines.length; at++) {
    const text = lines[at] as string;
    if (END_OF_HEADER.test(text)) break;
    const label = LABEL.exec(text);
    if (label) {
      flush();
      current = {
        key: (label[1] as string).trim().toLowerCase().replace(/\s+/g, '-'),
        text: collapse(label[2] as string),
        line: firstLine + at,
      };
    } else if (current && /^[ \t]+\S/.test(text) && !/^[ \t]*[-*][ \t]/.test(text)) {
      current.text = collapse(`${current.text} ${text}`);
    } else {
      flush();
    }
  }
  flush();
  return entries;
}

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();
