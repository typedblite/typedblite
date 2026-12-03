import { describe, expect, it } from 'vitest';

import { titleOf } from './title.js';
import type { FrontMatterEntry } from './yaml-subset.js';

const entry = (key: string, ...values: string[]): FrontMatterEntry => ({ key, values, line: 2 });

describe('a document title', () => {
  it('is the front matter title first, even when there is an H1', () => {
    expect(titleOf([entry('title', ' Declared ')], '# Heading\n', 'docs/a.md')).toBe('Declared');
  });

  it('is the first H1 when the front matter has no title, or an empty one', () => {
    expect(titleOf([], '\n# The Heading\n\nText\n', 'docs/a.md')).toBe('The Heading');
    expect(titleOf([entry('title')], '# The Heading\n', 'docs/a.md')).toBe('The Heading');
  });

  it('drops closing hashes, and ignores deeper headings', () => {
    expect(titleOf([], '## Not this\n# This ##\n', 'docs/a.md')).toBe('This');
  });

  it('does not take a # line inside a fenced code block for the title', () => {
    expect(titleOf([], '```sh\n# a shell comment\n```\n\n# Real\n', 'docs/a.md')).toBe('Real');
    expect(titleOf([], '~~~\n# in a tilde fence\n~~~\n', 'docs/a.md')).toBe('a');
  });

  it('is the file name without .md when there is neither', () => {
    expect(titleOf([], 'No heading here.\n', 'docs/guides/getting-started.md')).toBe('getting-started');
    expect(titleOf([], '', 'docs/guides/try-it.tql.md')).toBe('try-it.tql');
  });
});
