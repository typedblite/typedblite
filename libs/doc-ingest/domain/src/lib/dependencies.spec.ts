import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../../../../..');
const manifest = (path: string) => JSON.parse(readFileSync(join(ROOT, path, 'package.json'), 'utf8'));

/** Every `.ts` file beneath a directory, for the checks that read source. */
function sources(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const full = join(directory, entry);
    if (entry === 'node_modules' || entry === 'out') return [];
    return statSync(full).isDirectory() ? sources(full) : full.endsWith('.ts') ? [full] : [];
  });
}

describe('what the library depends on', () => {
  const own = manifest('libs/doc-ingest/domain');
  const store = manifest('libs/document-store/domain');

  it('has one dependency: the document store domain, at exactly that package version', () => {
    expect(own.dependencies).toEqual({ '@typedblite/document-store-domain': store.version });
  });

  it('pins that dependency exactly, as every published package in the bundle does', () => {
    expect(own.dependencies['@typedblite/document-store-domain']).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('is at the bundle version, so a release moves it with the others', () => {
    expect(own.version).toBe(store.version);
  });

  it('is never imported by the document store: the dependency runs one way', () => {
    const offenders = sources(join(ROOT, 'libs/document-store')).filter((file) =>
      /doc-ingest/.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
    expect(JSON.stringify(store.dependencies ?? {})).not.toContain('doc-ingest');
  });
});
