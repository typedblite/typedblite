import { describe, expect, it } from 'vitest';

import { normaliseText, splitFrontMatter } from './front-matter.js';

const file = 'docs/a.md';
const doc = '---\nstatus: accepted\nkind: adr\n---\n\n# Title\n\nBody.\n';

describe('splitting off the leading front matter', () => {
  it('takes the block between the first two fences, and the rest after them', () => {
    const split = splitFrontMatter(doc, file);
    expect(split.block).toEqual({ lines: ['status: accepted', 'kind: adr'], firstLine: 2 });
    expect(split.rest).toBe('\n# Title\n\nBody.\n');
    expect(split.restFirstLine).toBe(5);
    expect(split.problems).toEqual([]);
  });

  it('finds none in a file that does not open with a fence', () => {
    const text = '# Title\n\nNo metadata here.\n';
    const split = splitFrontMatter(text, file);
    expect(split.block).toBeUndefined();
    expect(split.rest).toBe(text);
    expect(split.restFirstLine).toBe(1);
    expect(split.problems).toEqual([]);
  });

  it('finds none when a blank line comes before the fence: only line 1 can open it', () => {
    expect(splitFrontMatter('\n---\nstatus: x\n---\n', file).block).toBeUndefined();
  });

  it('does not read a thematic break lower in the body as front matter', () => {
    const text = '# Title\n\nText.\n\n---\n\nMore.\n---\n';
    const split = splitFrontMatter(text, file);
    expect(split.block).toBeUndefined();
    expect(split.problems).toEqual([]);
  });

  it('accepts `...` as the closing line, and trailing spaces on a fence', () => {
    expect(splitFrontMatter('---  \na: b\n...\nrest', file).block?.lines).toEqual(['a: b']);
  });

  it('reads an empty block as a block with no lines', () => {
    const split = splitFrontMatter('---\n---\nbody', file);
    expect(split.block).toEqual({ lines: [], firstLine: 2 });
    expect(split.rest).toBe('body');
  });

  it('names a block that never closes, and reads the file as having none', () => {
    const split = splitFrontMatter('---\nstatus: accepted\n\n# Title\n', file);
    expect(split.block).toBeUndefined();
    expect(split.rest).toBe('---\nstatus: accepted\n\n# Title\n');
    expect(split.problems).toEqual([
      expect.objectContaining({ type: 'malformed-front-matter', file, line: 1, detail: expect.stringContaining('never closed') }),
    ]);
  });
});

describe('normalising the text first', () => {
  it('drops a leading byte-order mark, so a BOM does not hide the opening fence', () => {
    expect(splitFrontMatter(`﻿${doc}`, file).block?.lines).toEqual(['status: accepted', 'kind: adr']);
  });

  it('turns CRLF and a lone CR into LF', () => {
    expect(normaliseText('a\r\nb\rc\n')).toBe('a\nb\nc\n');
  });

  it('gives the same split for a CRLF copy as for the LF original', () => {
    const crlf = doc.replace(/\n/g, '\r\n');
    expect(splitFrontMatter(crlf, file)).toEqual(splitFrontMatter(doc, file));
  });

  it('stores the normalised text: the body is the same bytes on every platform', () => {
    expect(splitFrontMatter(`﻿${doc.replace(/\n/g, '\r\n')}`, file).text).toBe(doc);
  });
});
