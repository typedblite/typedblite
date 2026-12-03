import { describe, expect, it } from 'vitest';

import { linksOf } from './links.js';
import { readMetadata } from './metadata.js';
import { referencesOf } from './references.js';
import { resolveLink } from './resolve-link.js';
import { resolveReference, type KnownDocument } from './resolve-reference.js';

const known: KnownDocument[] = [
  { documentId: 'p:adr-008-the-editor', path: 'docs/architecture/adr-008-the-editor.md' },
  { documentId: 'p:adr-009-wasm', path: 'docs/architecture/adr-009-wasm.md' },
];

const source = (markdown: string) => {
  const metadata = readMetadata(markdown, 'docs/planning/a.md');
  return { references: referencesOf(metadata.entries), links: linksOf(metadata.rest, metadata.restFirstLine) };
};

describe('from text to edges, checked to fail', () => {
  it('resolves `extends: [adr-008]` to the ADR whose file starts `adr-008-`', () => {
    const { references } = source('---\nextends: [adr-008]\n---\n# T\n');
    expect(references).toHaveLength(1);
    expect(resolveReference(references[0]?.token ?? '', known, 'p:planning/a')).toEqual({
      status: 'resolved',
      documentId: 'p:adr-008-the-editor',
    });
  });

  it('gives the ambiguity result when two documents match', () => {
    const two = [...known, { documentId: 'p:adr-008-another', path: 'docs/architecture/adr-008-another.md' }];
    const { references } = source('---\nextends: [adr-008]\n---\n# T\n');
    expect(resolveReference(references[0]?.token ?? '', two, 'p:planning/a').status).toBe('ambiguous');
  });

  it('draws no edge for a link inside backticks, and one for the same link outside them', () => {
    const inCode = source('# T\n\nWrite `[the ADR](../architecture/adr-009-wasm.md)` like that.\n');
    expect(inCode.links).toEqual([]);

    const outside = source('# T\n\nSee [the ADR](../architecture/adr-009-wasm.md).\n');
    expect(outside.links).toHaveLength(1);
    expect(resolveLink(outside.links[0]!, 'docs/planning/a.md', known, 'p:planning/a')).toEqual({
      status: 'resolved',
      documentId: 'p:adr-009-wasm',
    });
  });

  it('gives a link the line it is on in the file, front matter included', () => {
    expect(source('---\na: b\n---\n# T\n\n[x](y.md)\n').links[0]?.line).toBe(6);
  });
});
