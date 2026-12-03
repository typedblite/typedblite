import type { Problem } from './problems.js';

/** One `key: value` of a front-matter block. A list gives several values, an empty scalar gives none. */
export interface FrontMatterEntry {
  readonly key: string;
  readonly values: readonly string[];
  /** The 1-based line of the key in the file. */
  readonly line: number;
}

export interface ParsedFrontMatter {
  /** Empty whenever `problem` is set: a block is read whole or not at all (ADR-016 D3). */
  readonly entries: readonly FrontMatterEntry[];
  readonly problem?: Problem;
}

/** Thrown inside the parser only, and turned into the one named problem at its edge. */
class Malformed extends Error {
  constructor(
    readonly line: number,
    reason: string,
  ) {
    super(reason);
  }
}

const KEY_LINE = /^([A-Za-z0-9_][A-Za-z0-9_.-]*)[ \t]*:(?:[ \t]+(.*)|[ \t]*)$/;
const TAB = 'a tab is used for indentation: YAML allows only spaces';
const LIST_ITEM = /^[ \t]*-[ \t]+(.*)$/;

/**
 * Read the lines of a front-matter block as the small YAML subset the repository's documents use (ADR-016 D3): `key: value`
 * where a value is a plain, single-quoted or double-quoted scalar, an inline list `[a, b]` (or `[]`), or nothing followed by
 * `- item` lines; blank lines and `#` comment lines. **A scalar is always a string**: `2026-12-02` stays `2026-12-02`.
 *
 * This is deliberately not YAML. Anything outside the subset is not guessed at: the first thing the reader cannot make sense of
 * ends the read, and the result is no entries and **one** problem naming the file, the line and the reason.
 */
export function parseFrontMatter(lines: readonly string[], firstLine: number, file: string): ParsedFrontMatter {
  try {
    return { entries: readEntries(lines, firstLine) };
  } catch (error) {
    if (!(error instanceof Malformed)) throw error;
    return { entries: [], problem: { type: 'malformed-front-matter', file, line: error.line, detail: error.message } };
  }
}

function readEntries(lines: readonly string[], firstLine: number): FrontMatterEntry[] {
  const entries: FrontMatterEntry[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < lines.length; index++) {
    const text = lines[index] ?? '';
    const line = firstLine + index;
    if (text.trim() === '' || text.trimStart().startsWith('#')) continue;

    if (/^ *\t/.test(text)) throw new Malformed(line, TAB);
    const match = KEY_LINE.exec(text);
    if (!match) {
      if (/^[ ]+[A-Za-z0-9_][A-Za-z0-9_.-]*[ \t]*:(\s|$)/.test(text)) {
        throw new Malformed(line, 'a nested map: only flat `key: value` pairs and lists are supported');
      }
      throw new Malformed(line, 'this line is not a `key: value` pair');
    }
    const key = match[1] as string;
    if (seen.has(key.toLowerCase())) throw new Malformed(line, `the key "${key}" appears twice in one block`);
    seen.add(key.toLowerCase());
    const rest = (match[2] ?? '').trim();

    if (rest === '') {
      const items: string[] = [];
      while (index + 1 < lines.length) {
        const item = LIST_ITEM.exec(lines[index + 1] ?? '');
        if (!item) break;
        index++;
        if (/^ *\t/.test(lines[index] ?? '')) throw new Malformed(firstLine + index, TAB);
        const itemText = (item[1] as string).trim();
        if (/^[A-Za-z0-9_][A-Za-z0-9_.-]*:(\s|$)/.test(itemText)) {
          throw new Malformed(firstLine + index, 'a nested map inside a list: only flat items are supported');
        }
        items.push(readScalar(itemText, firstLine + index));
      }
      entries.push({ key, values: items, line });
    } else if (/^[&*!]/.test(rest)) {
      throw new Malformed(line, 'an anchor, alias or tag (& * !) is not supported');
    } else if (/^[|>][+-]?[0-9]?$/.test(rest)) {
      throw new Malformed(line, 'a block scalar (| or >) is not supported: write the value on one line');
    } else if (rest.startsWith('[')) {
      entries.push({ key, values: readInlineList(rest, line), line });
    } else {
      entries.push({ key, values: [readScalar(rest, line)], line });
    }
  }
  return entries;
}

/** A plain scalar ends at a ` #` comment; a quoted one ends at its closing quote, and only a comment may follow it. */
function readScalar(text: string, line: number): string {
  const quote = text[0];
  if (quote === '"' || quote === "'") {
    const { value, end } = readQuoted(text, 0, line);
    const after = text.slice(end).trim();
    if (after !== '' && !after.startsWith('#')) throw new Malformed(line, 'text follows the closing quote');
    return value;
  }
  const comment = text.search(/[ \t]#/);
  return (comment === -1 ? text : text.slice(0, comment)).trim();
}

function readQuoted(text: string, start: number, line: number): { value: string; end: number } {
  const quote = text[start] as string;
  let value = '';
  for (let at = start + 1; at < text.length; at++) {
    const char = text[at] as string;
    if (quote === "'" && char === "'") {
      if (text[at + 1] === "'") {
        value += "'";
        at++;
        continue;
      }
      return { value, end: at + 1 };
    }
    if (quote === '"' && char === '\\' && at + 1 < text.length) {
      value += text[at + 1];
      at++;
      continue;
    }
    if (quote === '"' && char === '"') return { value, end: at + 1 };
    value += char;
  }
  throw new Malformed(line, `the ${quote} quote is never closed`);
}

function readInlineList(text: string, line: number): string[] {
  const items: string[] = [];
  let at = 1;
  for (;;) {
    while (text[at] === ' ' || text[at] === '\t') at++;
    if (at >= text.length) throw new Malformed(line, 'the [ list is never closed');
    if (text[at] === ']') {
      at++;
      break;
    }
    if (text[at] === '"' || text[at] === "'") {
      const { value, end } = readQuoted(text, at, line);
      items.push(value);
      at = end;
    } else {
      let end = at;
      while (end < text.length && text[end] !== ',' && text[end] !== ']') end++;
      const value = text.slice(at, end).trim();
      if (value === '') throw new Malformed(line, 'a list item is empty');
      items.push(value);
      at = end;
    }
    while (text[at] === ' ' || text[at] === '\t') at++;
    if (at >= text.length) throw new Malformed(line, 'the [ list is never closed');
    if (text[at] === ',') at++;
    else if (text[at] !== ']') throw new Malformed(line, 'a list item is not followed by a comma or ]');
  }
  const after = text.slice(at).trim();
  if (after !== '' && !after.startsWith('#')) throw new Malformed(line, 'text follows the closing ]');
  return items;
}
