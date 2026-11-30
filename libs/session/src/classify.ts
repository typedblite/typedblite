/**
 * What a statement is, found from its text alone: the one classifier the CLI and the engine host share.
 *
 * 🔴 Classification is **textual, on the leading keyword**, and that is deliberate rather than lazy. The
 * interpreter already parses properly and rejects what it cannot run; duplicating a parse here to decide
 * which of its three methods to call would be a second, worse parser that can disagree with the real one.
 * This only has to answer "which method", and the interpreter has the final say on whether the text is
 * valid at all.
 */

/**
 * - `empty`: nothing but whitespace.
 * - `define`: a schema block, starting `define`, `redefine` or `undefine`, run by the interpreter's `define`.
 * - `read`: a pipeline with no write stage, run by `query`.
 * - `write`: anything else, run by `execute`.
 */
export type StatementKind = 'empty' | 'define' | 'read' | 'write';

const SCHEMA_BLOCK = /^(define|redefine|undefine)\b/i;

/**
 * The source with each comment turned to spaces, so that every offset stays the source's own. A `#` inside a string
 * starts no comment.
 *
 * 🔴 Every decision here is made on this, never on the source: a comment before `redefine` once had it run as a query,
 * which reported success and changed nothing (#135).
 */
function blankComments(source: string): string {
  return source.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#[^\n]*/g, (found) => (found.startsWith('#') ? ' '.repeat(found.length) : found));
}

/** Classify one statement. It never throws and never touches a store. */
export function classifyStatement(source: string): StatementKind {
  const text = blankComments(source).trim();
  if (!text) return 'empty';
  // 🔴 All three schema keywords. `redefine` and `undefine` once fell through to `query()`, which answers a
  // schema clause with no rows: it reported success and changed nothing.
  if (SCHEMA_BLOCK.test(text)) return 'define';
  return isRead(text) ? 'read' : 'write';
}

/**
 * A read is a pipeline with no write stage. 🔴 It used to be "a pipeline with `select`", so a bare `match`
 * went to `execute()`, which skips a pipeline with nothing to write and reports success: `(0 rows)` for
 * `match $x isa ganesh;` (`d-20260911-a-match-pipeline-with-no-select`). String literals are blanked first so
 * `has note "please insert this"` is not mistaken for a write.
 */
function isRead(text: string): boolean {
  // Both quote styles — `STRING` admits `'…'` since Phase 06 (review, round 1).
  const withoutStrings = text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""');
  return !/\b(insert|delete|put|update)\b/i.test(withoutStrings);
}

/**
 * Split a source into statements a session can run one at a time.
 *
 * A pipeline may span lines and semicolons: `match $s isa project, has project-id "x";` followed by `insert …;`
 * is one pipeline, so splitting on `;` alone would tear every `match … insert` in half. A statement ends at a `;`
 * that is not followed by a stage keyword.
 *
 * @privateRemarks
 * 🔴 The rule is the same ordering the grammar encodes, where `match` is followed by an optional write and an
 * optional projection.
 */
export function splitStatements(source: string): string[] {
  const text = source.replace(/^\s*#[^\n]*$/gm, '');
  return statementBounds(text).map(([from, to]) => text.slice(from, to));
}

/** A statement of a source, as {@link locateStatements} finds it. */
export interface LocatedStatement {
  /** The statement as written, comments inside it kept: what to run. */
  readonly text: string;
  /** The line it starts on, counted from 0, as an LSP position is. */
  readonly line: number;
  /** The character it starts at on that line, counted from 0. */
  readonly character: number;
}

/**
 * The statements {@link splitStatements} finds, where they are: each one's text as written and its position, so a
 * range the engine reports for a statement can be placed in the file it came from.
 *
 * @privateRemarks
 * The same splitting loop, run over the source with each comment line blanked to spaces instead of removed, so every
 * offset is the source's own. A comment line is whitespace to the loop either way, so the statements are the same.
 */
export function locateStatements(source: string): LocatedStatement[] {
  const text = source.replace(/^[ \t]*#[^\n]*$/gm, (comment) => ' '.repeat(comment.length));
  return statementBounds(text).map(([from, to]) => {
    const before = source.slice(0, from);
    const line = before.split('\n').length - 1;
    return { text: source.slice(from, to), line, character: from - (before.lastIndexOf('\n') + 1) };
  });
}

/**
 * Where each statement of a text starts and ends: `[from, to)`, with no whitespace or comment around it. A comment
 * inside a statement is part of it.
 */
function statementBounds(source: string): Array<[number, number]> {
  const text = blankComments(source);
  const bounds: Array<[number, number]> = [];
  const trimmed = (from: number, to: number): [number, number] | undefined => {
    while (from < to && /\s/.test(text[from]!)) from += 1;
    while (to > from && /\s/.test(text[to - 1]!)) to -= 1;
    return from < to ? [from, to] : undefined;
  };
  let start = 0;
  // 🔴 A `;` inside brackets or a string ends nothing: a `fetch` sub-query (`[ match …; fetch { … }; ]`) and a block
  // (`not { …; }`) hold their own. An end-of-line `#` comment is skipped to the line's end.
  let depth = 0;
  let quote: string | undefined;

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote !== undefined) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = undefined;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === '{' || c === '[' || c === '(') depth += 1;
    else if (c === '}' || c === ']' || c === ')') depth = Math.max(0, depth - 1);
    if (c !== ';' || depth > 0) continue;
    const statement = text.slice(start, i + 1);
    const body = statement.trim();
    if (!body) {
      start = i + 1;
      continue;
    }
    const rest = text.slice(i + 1);

    // A statement never begins with a variable or a role list, so `insert $a isa a; $b isa b;` is one insert: what
    // follows a `;` with `$` or `(` is another pattern of the same stage.
    if (/^\s*[$(]/.test(rest)) continue;

    // A schema block holds many definitions, each `;`-terminated, so it ends only where a pipeline
    // begins, or a block of another kind (the engine refuses `define` mixed with the others), or at the
    // end of the input.
    const block = SCHEMA_BLOCK.exec(body)?.[1]?.toLowerCase();
    if (block) {
      const next = /^\s*(match|insert|put|delete|update|define|redefine|undefine)\b/i.exec(rest)?.[1]?.toLowerCase();
      if (!next || next === block) continue;
    } else if (/^match\b/i.test(body)) {
      // A `match` is `;`-separated patterns followed by a write and/or a projection, so its
      // internal semicolons are NOT terminators. The pipeline ends once its LAST stage has been
      // consumed — the stage order the grammar encodes: `match (write)? (select)? (reduce)?`. A
      // `select` followed by a `reduce` is not the end (Phase 06 review, round 4).
      if (!/\b(insert|put|delete|update|select|reduce|sort|offset|limit|distinct|require|fetch)\b/i.test(body)) continue;
      // A stage that only reshapes the stream — and a `fetch`, which ends it — continues the
      // pipeline it follows: `match …; select $x; sort $x; limit 1;` is one query.
      if (/^\s*(select|reduce|sort|offset|limit|distinct|require|fetch)\b/i.test(rest)) continue;
    }

    bounds.push(trimmed(start, i + 1)!);
    start = i + 1;
  }

  const tail = trimmed(start, text.length);
  if (tail) bounds.push(tail);
  return bounds;
}
