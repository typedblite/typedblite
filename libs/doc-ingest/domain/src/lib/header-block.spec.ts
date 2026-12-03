import { describe, expect, it } from 'vitest';

import { parseHeaderBlock } from './header-block.js';

const read = (text: string) => parseHeaderBlock(text.split('\n'));
const flat = (text: string) => Object.fromEntries(read(text).map((entry) => [entry.key, entry.values]));

const adr = `# ADR-009: TypeDBLite Runs in the Browser

- **Status:** Accepted
- **Date:** 2026-11-12
- **Decision owners:** TypeDBLite maintainers
- **Amends:** [ADR-002](adr-002.md) Decision 9, which retired an earlier
  WASM adapter
- **Feature:** [Sync Demo](../sync-demo.feature.md)

> Accepted under the founder's decision.

## Context

- **Status:** Superseded (an example further down, not this document's claim)
`;

describe('the header-block fallback', () => {
  it('reads the labelled lines under the H1, with the label as a lower-case hyphenated key', () => {
    expect(flat(adr)).toEqual({
      status: ['Accepted'],
      date: ['2026-11-12'],
      'decision-owners': ['TypeDBLite maintainers'],
      amends: ['[ADR-002](adr-002.md) Decision 9, which retired an earlier WASM adapter'],
      feature: ['[Sync Demo](../sync-demo.feature.md)'],
    });
  });

  it('never reads a claim below the first ## heading', () => {
    expect(flat(adr).status).toEqual(['Accepted']);
    expect(read(`# T\n\n## Context\n\n- **Status:** Accepted\n`)).toEqual([]);
  });

  it('ends at a rule or a code fence as well', () => {
    expect(read('# T\n\n- **Status:** a\n\n---\n\n- **Date:** b\n').map((entry) => entry.key)).toEqual(['status']);
    expect(read('# T\n\n- **Status:** a\n```\n- **Date:** b\n```\n').map((entry) => entry.key)).toEqual(['status']);
  });

  it('reads nothing from a file that does not open with an H1', () => {
    expect(read('Some intro.\n\n# T\n\n- **Status:** a\n')).toEqual([]);
    expect(read('')).toEqual([]);
  });

  it('skips a bold line that has no label colon, and a plain bullet', () => {
    expect(read('# T\n\n- **Engine replaced 2026-08-29** — note\n- plain bullet\n- **Status:** a\n').map((entry) => entry.key)).toEqual(['status']);
  });

  it('does not join a following bullet into a wrapped value', () => {
    expect(flat('# T\n\n- **Status:** a\n  - nested bullet\n- **Date:** b\n')).toEqual({ status: ['a'], date: ['b'] });
  });

  it('records the line each label is on', () => {
    expect(read(adr).map((entry) => entry.line)).toEqual([3, 4, 5, 6, 8]);
  });
});
