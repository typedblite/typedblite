import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * 🔴 The library is pure: no I/O and no framework (ADR-016 D2).
 *
 * An allow-list, not a deny-list: every import in `src/` must be relative or the one package the library depends on. A deny-list
 * of `node:fs` and `@nestjs/*` would let `node:child_process`, `fs` (no prefix) or the next framework through.
 * `tsconfig.src.json` also sets `types: []`, so a Node global fails the build; this reads the imports, which the build does not.
 */
const ALLOWED = new Set(['@typedblite/document-store-domain']);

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

describe('the library is pure', () => {
  const root = join(import.meta.dirname, '..');

  it('imports nothing but relative modules and the document store domain', () => {
    const offences = productionSources(root).flatMap((file) =>
      forbidden(specifiersOf(readFileSync(file, 'utf8'))).map((s) => `${file.slice(root.length)}: ${s}`),
    );
    expect(offences).toEqual([]);
  });

  it('declares no NestJS dependency of any kind', () => {
    const manifest = JSON.parse(readFileSync(join(root, '..', 'package.json'), 'utf8'));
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

    it('allows a relative import and the one dependency', () => {
      const text = "import { a } from './a.js';\nimport type { B } from '../b.js';\nexport type { C } from '@typedblite/document-store-domain';";
      expect(specifiersOf(text)).toHaveLength(3);
      expect(forbidden(specifiersOf(text))).toEqual([]);
    });
  });
});
