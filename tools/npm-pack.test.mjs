// `npm run test-tools`: tools/npm-pack.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { packResult } from './npm-pack.mjs';

const entry = { name: '@typedblite/runtime', version: '1.1.0', filename: 'typedblite-runtime-1.1.0.tgz', files: [{ path: 'package.json' }] };

test('npm 11 and earlier: an array with the one package', () => {
  assert.deepEqual(packResult(JSON.stringify([entry])), entry);
});

test('npm 12: an object keyed by the package name', () => {
  assert.deepEqual(packResult(JSON.stringify({ '@typedblite/runtime': entry })), entry);
});

test('output that does not describe exactly one package is refused', () => {
  assert.throws(() => packResult('[]'), /described 0 packages/);
  assert.throws(() => packResult(JSON.stringify({ a: entry, b: entry })), /described 2 packages/);
  assert.throws(() => packResult('null'), /described 0 packages/);
});
