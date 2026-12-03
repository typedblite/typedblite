import { describe, expect, it } from 'vitest';

import { readMetadata } from './metadata.js';

const file = 'docs/a.md';
const keys = (markdown: string) => readMetadata(markdown, file).entries.map((entry) => entry.key);

const withFrontMatter = '---\nstatus: accepted\nkind: adr\n---\n\n# Title\n\nBody.\n';

describe('where the metadata comes from', () => {
  it('reads the front matter when there is some', () => {
    const metadata = readMetadata(withFrontMatter, file);
    expect(metadata.source).toBe('front-matter');
    expect(metadata.entries.map((entry) => [entry.key, entry.values])).toEqual([
      ['status', ['accepted']],
      ['kind', ['adr']],
    ]);
  });

  it('reads the header block only when there is no front matter', () => {
    const header = '# T\n\n- **Status:** Accepted\n';
    expect(readMetadata(header, file).source).toBe('header-block');
    expect(readMetadata(`---\nowner: x\n---\n${header}`, file).entries.map((entry) => entry.key)).toEqual(['owner']);
  });

  it('has none for a file with neither', () => {
    expect(readMetadata('Just prose.\n', file)).toMatchObject({ source: 'none', entries: [], problems: [] });
  });

  it('still hands back the body of a file whose front matter is malformed', () => {
    const metadata = readMetadata('---\nstatus: |\n  x\n---\n\n# Title\n', file);
    expect(metadata.entries).toEqual([]);
    expect(metadata.problems).toHaveLength(1);
    expect(metadata.rest).toBe('\n# Title\n');
    expect(metadata.restFirstLine).toBe(5);
  });
});

describe('checked to fail', () => {
  it('does not read a status placed below the first heading', () => {
    expect(keys('# Title\n\nstatus: accepted\n\n## Section\n\nstatus: accepted\n')).toEqual([]);
    expect(keys('# Title\n\n## Section\n\n- **Status:** accepted\n')).toEqual([]);
    expect(keys('Intro line.\n\n# Title\n\nstatus: accepted\n')).toEqual([]);
  });

  it('gives the unclosed-block problem, and no entries, when the closing --- is removed', () => {
    const unclosed = withFrontMatter.replace('---\n\n# Title', '\n# Title');
    const metadata = readMetadata(unclosed, file);
    expect(metadata.entries).toEqual([]);
    expect(metadata.problems).toEqual([expect.objectContaining({ type: 'malformed-front-matter', file, line: 1 })]);
  });

  it('extracts a CRLF copy to exactly what the LF copy gives', () => {
    for (const fixture of [withFrontMatter, '# T\n\n- **Status:** a\n  wrapped\n', '---\nstatus: |\n---\n']) {
      expect(readMetadata(fixture.replace(/\n/g, '\r\n'), file)).toEqual(readMetadata(fixture, file));
      expect(readMetadata(`﻿${fixture.replace(/\n/g, '\r\n')}`, file)).toEqual(readMetadata(fixture, file));
    }
  });
});
