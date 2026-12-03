import { describe, expect, it } from 'vitest';

import * as library from '../index.js';

describe('the package entry point', () => {
  it('loads', () => {
    expect(library).toBeDefined();
  });
});
