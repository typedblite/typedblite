import { describe, expect, it } from 'vitest';

import * as typedbServer from '../src/index.js';

/**
 * The values the entry point exports. Adding or removing one is a decision: update this list, and the changelog.
 * The stub client, `connectWith` and the value renderer stay inside the package.
 */
describe('the entry point', () => {
  it('exports exactly these values', () => {
    expect(Object.keys(typedbServer).sort()).toEqual(
      ['ANSWER_COUNT_LIMIT', 'TypeDBServerDiagnosticCode', 'TypeDBServerEngine'].sort(),
    );
  });

  it('keeps the way to give a client of its own off the class', () => {
    expect(Object.getOwnPropertyNames(typedbServer.TypeDBServerEngine).filter((name) => name === 'over')).toEqual([]);
  });
});
