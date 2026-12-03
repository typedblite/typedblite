import { describe, expect, it } from 'vitest';

import { linksOf } from './links.js';

const targets = (text: string) => linksOf(text).map((link) => link.target);

describe('extracting links to Markdown files', () => {
  it('reads an inline link, with its text and line', () => {
    expect(linksOf('Intro.\nSee [the ADR](adr-001.md) here.', 5)).toEqual([{ target: 'adr-001.md', text: 'the ADR', line: 6 }]);
  });

  it('drops a fragment and a query', () => {
    expect(targets('[a](x.md#section) [b](y.md?v=1#z)')).toEqual(['x.md', 'y.md']);
  });

  it('reads a title after the target, in any of the three quote forms', () => {
    expect(targets(`[a](x.md "A title") [b](y.md 'T') [c](z.md (T))`)).toEqual(['x.md', 'y.md', 'z.md']);
  });

  it('reads an angle-bracketed target, with spaces, and decodes %20', () => {
    expect(targets('[a](<my file.md>) [b](my%20other%20file.md)')).toEqual(['my file.md', 'my other file.md']);
  });

  it('reads several links on a line, and a link whose text holds brackets or an image', () => {
    expect(targets('[a](a.md) and [b [x]](b.md) and [![logo](l.png)](c.md)')).toEqual(['a.md', 'b.md', 'c.md']);
  });

  it('keeps a relative path as written', () => {
    expect(targets('[a](../../planning/x/y.feature.md) [b](./z.md)')).toEqual(['../../planning/x/y.feature.md', './z.md']);
  });
});

describe('what is not a link', () => {
  it('skips external URLs, an anchor alone, and a target that is not Markdown', () => {
    expect(targets('[a](https://x.dev/a.md) [b](mailto:a@b.dev) [c](//host/a.md) [d](#section) [e](pic.png) [f](notes.txt) [g]()')).toEqual([]);
  });

  it('skips an image', () => {
    expect(targets('![diagram](diagram.md) ![a](x.md)')).toEqual([]);
  });

  it('skips anything inside a fenced code block, backticks or tildes, and resumes after it', () => {
    expect(targets('[a](a.md)\n```md\n[b](b.md)\n```\n[c](c.md)\n~~~\n[d](d.md)\n~~~\n[e](e.md)')).toEqual(['a.md', 'c.md', 'e.md']);
  });

  it('does not end a fence on a shorter fence, or on one of the other character', () => {
    expect(targets('````\n```\n[a](a.md)\n~~~\n[b](b.md)\n````\n[c](c.md)')).toEqual(['c.md']);
  });

  it('skips a link written inside an inline code span, and reads one beside it', () => {
    expect(targets('Write `[text](target.md)` like [this](real.md).')).toEqual(['real.md']);
    expect(targets('``[a](a.md)`` and `x` [b](b.md)')).toEqual(['b.md']);
  });

  it('keeps line numbers right after a fence', () => {
    expect(linksOf('```\nx\n```\n[a](a.md)', 10)).toEqual([{ target: 'a.md', text: 'a', line: 13 }]);
  });
});
