import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * 🔴 This is **the only layer that touches the file system** (ADR-016 D1, ADR-015 S3). It may import the Node file-system and path modules,
 * NestJS, and the application and domain it serves. Nothing may depend on it: no library but a composition root imports it.
 *
 * An allow-list, not a deny-list: every import in `src/` must be relative or one of the specifiers below. A deny-list of
 * `node:fs` would let `fs`, `node:fs/promises` and the next file-system module through.
 */
const ALLOWED = new Set<string>([
  'node:fs',
  'node:fs/promises',
  'node:path',
  '@nestjs/common',
  '@nestjs/cqrs',
  '@typedblite/doc-ingest-application',
  '@typedblite/doc-ingest-domain',
]);

/** The `@typedblite/*` packages this library declares as dependencies, each at the bundle version and nothing else. */
const DECLARED = ['@typedblite/doc-ingest-application', '@typedblite/doc-ingest-domain'];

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

const root = join(import.meta.dirname);
const manifest = JSON.parse(readFileSync(join(root, '..', 'package.json'), 'utf8'));
const bundleVersion = JSON.parse(readFileSync(join(root, '..', '..', '..', 'content-revision', 'package.json'), 'utf8')).version;

describe('what the doc-ingest infrastructure depends on', () => {
  it('imports nothing but relative modules and its declared packages', () => {
    const offences = productionSources(root).flatMap((file) =>
      forbidden(specifiersOf(readFileSync(file, 'utf8'))).map((s) => `${file.slice(root.length)}: ${s}`),
    );
    expect(offences).toEqual([]);
  });

  it('declares exactly its packages, each at the bundle version, and pins them', () => {
    expect(Object.keys(manifest.dependencies).sort()).toEqual([...DECLARED].sort());
    expect(manifest.version).toBe(bundleVersion);
    for (const [name, version] of Object.entries<string>(manifest.dependencies)) {
      if (name.startsWith('@typedblite/')) expect(version).toBe(bundleVersion);
    }
  });

  it('is imported by no other library, only by a composition root', () => {
    const libs = join(root, '..', '..', '..');
    const importers = readdirSync(libs).flatMap((group) => {
      const groupDir = join(libs, group);
      if (!statSync(groupDir).isDirectory()) return [];
      return readdirSync(groupDir)
        .map((layer) => join(groupDir, layer, 'package.json'))
        .filter((file) => file !== join(root, '..', 'package.json'))
        .filter((file) => {
          try {
            return readFileSync(file, 'utf8').includes('@typedblite/doc-ingest-infrastructure');
          } catch {
            return false;
          }
        });
    });
    expect(importers).toEqual([]);
  });

  describe('the scanner itself (so it cannot pass by finding nothing)', () => {
    it.each([
      ["import { readFileSync } from 'node:fs';", 'node:fs'],
      ["import { join } from 'path';", 'path'],
      ["const fs = await import('node:fs/promises');", 'node:fs/promises'],
      ["const fs = require('fs');", 'fs'],
      ["import 'reflect-metadata';", 'reflect-metadata'],
      ["import { x } from '@typedblite/node-host';", '@typedblite/node-host'],
    ])('flags %s', (text, specifier) => {
      expect(forbidden(specifiersOf(text)).filter((s) => s === specifier)).toEqual(ALLOWED.has(specifier) ? [] : [specifier]);
    });

    it('allows a relative import', () => {
      expect(forbidden(specifiersOf("import { a } from './a.js';\nimport type { B } from '../b.js';"))).toEqual([]);
    });
  });
});
