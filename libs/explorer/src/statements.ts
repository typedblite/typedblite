import type { LocatedStatement } from './host-types.js';

/** A cursor position: the line and the character, both counted from 0, as the editor reports them. */
export interface Position {
  readonly line: number;
  readonly character: number;
}

const before = (a: Position, b: Position): boolean => a.line < b.line || (a.line === b.line && a.character <= b.character);

/**
 * The statement the cursor is in or just after: the last one that starts at or before it. A cursor in the blank space after a
 * statement belongs to that statement, which is where a person who has just typed one has left it, and a cursor before the first
 * statement belongs to none. `statements` come from the host's `statement.locate`, in the order of the source.
 */
export function statementAt(statements: readonly LocatedStatement[], cursor: Position): LocatedStatement | undefined {
  let found: LocatedStatement | undefined;
  for (const statement of statements) {
    if (before(statement, cursor)) found = statement;
    else break;
  }
  return found;
}
