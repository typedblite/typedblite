import { describe, expect, it } from 'vitest';

import { identityOf } from './identity.js';
import { normalisePath } from './path.js';

describe('the path a document is stored under', () => {
  it('uses forward slashes on every platform: a Windows path in, the same document out', () => {
    expect(identityOf('docs\\guides\\getting-started.md', 'note', 'p')).toEqual(identityOf('docs/guides/getting-started.md', 'note', 'p'));
    expect(identityOf('docs\\guides\\a.md', 'note', 'p').path).toBe('docs/guides/a.md');
  });

  it('drops a leading ./ and doubled or trailing slashes', () => {
    expect(normalisePath('./docs//a.md')).toBe('docs/a.md');
    expect(normalisePath('.\\docs\\a.md')).toBe('docs/a.md');
  });

  it('refuses an empty path, the one input it cannot identify', () => {
    expect(() => normalisePath('')).toThrow(/needs a path/);
    expect(() => normalisePath('./')).toThrow(/needs a path/);
  });
});

describe('the id a document is stored under', () => {
  it("is an ADR's file name without .md, whichever folder it is in", () => {
    expect(identityOf('docs/architecture/adr-015-the-stores.md', 'adr', 'typedblite').documentId).toBe('typedblite:adr-015-the-stores');
    expect(identityOf('elsewhere/adr-015-the-stores.md', 'adr', 'typedblite').documentId).toBe('typedblite:adr-015-the-stores');
  });

  it("is any other document's path without a leading docs/ and without .md", () => {
    expect(identityOf('docs/guides/getting-started.md', 'note', 'typedblite').documentId).toBe('typedblite:guides/getting-started');
    expect(identityOf('docs/planning/x/phases/01/checklist.md', 'checklist', 'typedblite').documentId).toBe(
      'typedblite:planning/x/phases/01/checklist',
    );
    expect(identityOf('README.md', 'note', 'typedblite').documentId).toBe('typedblite:README');
  });

  it('strips only a leading docs/, not one lower in the path', () => {
    expect(identityOf('packages/a/docs/x.md', 'note', 'p').documentId).toBe('p:packages/a/docs/x');
  });

  it('keeps two files with the same name in different folders apart', () => {
    expect(identityOf('docs/a/README.md', 'note', 'p').documentId).not.toBe(identityOf('docs/b/README.md', 'note', 'p').documentId);
  });

  it('uses the default namespace when none is given', () => {
    expect(identityOf('docs/a.md', 'note').documentId).toBe('default:a');
  });

  it('throws for a bad namespace and for a colon in the path', () => {
    expect(() => identityOf('docs/a.md', 'note', 'two words')).toThrow(/namespace/);
    expect(() => identityOf('docs/a:b.md', 'note', 'p')).toThrow(/colon/);
  });
});
