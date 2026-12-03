import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * 🔴 The domain is generic and framework-free, and what it may depend on is a short allow-list (ADR-011 D2, amended by ADR-015 S3;
 * ADR-016 D12 for the revision).
 *
 * An allow-list, not a deny-list: every import in `src/` must be relative or one of the packages the library declares. A deny-list
 * of `@nestjs/*` would let the next framework, `node:fs` or `fs` through. The two packages are `persistence-domain` (the
 * diagnostics the port returns) and `content-revision` (the revision a document is given, calculated here and never supplied).
 */
const ALLOWED = new Set(['@typedblite/persistence-domain', '@typedblite/content-revision']);

/** Every module specifier a source text imports, re-exports or `import()`s or `require()`s. */
export function specifiersOf(text: string): string[] {
  const found: string[] = [];
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /^\s*import\s+['"]([^'"]+)['"]/gm,
  ];
  for (const pattern of patterns) for (const match of text.matchAll(pattern)) found.push(match[1] as string);
  return found;
}

export function forbidden(specifiers: readonly string[]): string[] {
  return specifiers.filter((s) => !s.startsWith('./') && !s.startsWith('../') && !ALLOWED.has(s));
}

function productionSources(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const full = join(directory, entry);
    if (statSync(full).isDirectory()) return productionSources(full);
    return full.endsWith('.ts') && !full.endsWith('.spec.ts') ? [full] : [];
  });
}

const root = join(import.meta.dirname, '..');
const manifest = JSON.parse(readFileSync(join(root, '..', 'package.json'), 'utf8'));
const bundleVersion = JSON.parse(readFileSync(join(root, '..', '..', '..', 'content-revision', 'package.json'), 'utf8')).version;

describe('what the document store domain depends on', () => {
  it('imports nothing but relative modules and its two declared packages', () => {
    const offences = productionSources(root).flatMap((file) =>
      forbidden(specifiersOf(readFileSync(file, 'utf8'))).map((s) => `${file.slice(root.length)}: ${s}`),
    );
    expect(offences).toEqual([]);
  });

  it('declares exactly persistence-domain and content-revision, each at the bundle version', () => {
    expect(manifest.dependencies).toEqual({
      '@typedblite/content-revision': bundleVersion,
      '@typedblite/persistence-domain': bundleVersion,
    });
    expect(manifest.version).toBe(bundleVersion);
  });

  it('pins them exactly, as every published package in the bundle does', () => {
    for (const version of Object.values<string>(manifest.dependencies)) expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('declares no NestJS dependency of any kind', () => {
    const declared = Object.keys({
      ...manifest.dependencies,
      ...manifest.devDependencies,
      ...manifest.peerDependencies,
      ...manifest.optionalDependencies,
    });
    expect(declared.filter((name) => name.startsWith('@nestjs/'))).toEqual([]);
  });

  describe('the scanner itself (so it cannot pass by finding nothing)', () => {
    it.each([
      ["import { readFileSync } from 'node:fs';", 'node:fs'],
      ["import { join } from 'path';", 'path'],
      ["export * from '@nestjs/common';", '@nestjs/common'],
      ["const fs = await import('node:fs/promises');", 'node:fs/promises'],
      ["const fs = require('fs');", 'fs'],
      ["import 'reflect-metadata';", 'reflect-metadata'],
    ])('flags %s', (text, specifier) => {
      expect(forbidden(specifiersOf(text))).toEqual([specifier]);
    });

    it('allows a relative import and the two packages', () => {
      const text =
        "import { a } from './a.js';\nimport type { B } from '../b.js';\nimport type { C } from '@typedblite/persistence-domain';\nimport { computeRevision } from '@typedblite/content-revision';";
      expect(specifiersOf(text)).toHaveLength(4);
      expect(forbidden(specifiersOf(text))).toEqual([]);
    });
  });
});
