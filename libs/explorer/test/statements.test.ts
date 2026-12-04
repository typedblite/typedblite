import { describe, expect, it } from 'vitest';

import { statementAt, type LocatedStatement } from '../src/index.js';

const at = (line: number, character: number, text = `s${line}:${character}`): LocatedStatement => ({ text, line, character });
const source = [at(0, 0, 'define a'), at(2, 0, 'match b'), at(2, 20, 'match c'), at(5, 4, 'insert d')];

describe('statementAt', () => {
  it('is the statement the cursor is in', () => {
    expect(statementAt(source, { line: 0, character: 3 })?.text).toBe('define a');
    expect(statementAt(source, { line: 2, character: 5 })?.text).toBe('match b');
  });

  it('is the statement a cursor in the blank space after it belongs to', () => {
    expect(statementAt(source, { line: 1, character: 0 })?.text).toBe('define a');
    expect(statementAt(source, { line: 9, character: 0 })?.text).toBe('insert d');
  });

  it('takes the second of two statements on one line once the cursor reaches it', () => {
    expect(statementAt(source, { line: 2, character: 19 })?.text).toBe('match b');
    expect(statementAt(source, { line: 2, character: 20 })?.text).toBe('match c');
  });

  it('is the statement the cursor is exactly at the start of', () => {
    expect(statementAt(source, { line: 5, character: 4 })?.text).toBe('insert d');
    expect(statementAt(source, { line: 5, character: 3 })?.text).toBe('match c');
  });

  it('is nothing before the first statement, or in a source with none', () => {
    expect(statementAt([at(3, 2)], { line: 1, character: 0 })).toBeUndefined();
    expect(statementAt([], { line: 0, character: 0 })).toBeUndefined();
  });
});
