import { describe, expect, it } from 'vitest';

import { IntegerOutOfRangeError, valueText } from '../src/value-text.js';

/**
 * The golden table of ADR-019 D3: what TypeDB 3.10.4 answered (left, recorded in the TypeDB server workflow in
 * Phase 01) and the text TypeDBLite's runtime holds for the same inserted value (right, measured with the runtime).
 * A change to either engine that moves a row here moves `rowString` on one of them.
 */
const GOLDEN: ReadonlyArray<readonly [string, unknown, string]> = [
  ['string', 'text', 'text'],
  ['boolean', true, 'true'],
  ['date', '2026-12-13', '2026-12-13'],
  ['integer', 9007199254740991, '9007199254740991'],
  ['integer', -5, '-5'],
  ['double', 1.5, '1.5'],
  ['double', 2, '2.0'],
  ['double', 1000, '1000.0'],
  ['double', -0.25, '-0.25'],
  ['double', 1e21, '1e+21'],
  ['decimal', '12.3dec', '12.3'],
  ['decimal', '-7.0dec', '-7'],
  ['decimal', '0.0dec', '0'],
  ['decimal', '100.0dec', '100'],
  ['decimal', '-0.0dec', '0'],
  ['decimal', '0.5dec', '0.5'],
  ['datetime', '2026-12-13T10:11:12.345000000', '2026-12-13T10:11:12.345'],
  ['datetime', '2026-12-13T10:11:12.000000000', '2026-12-13T10:11:12'],
  ['datetime', '2026-12-13T10:11:12.100000000', '2026-12-13T10:11:12.1'],
  ['datetime', '2026-12-13T10:11:00.000000000', '2026-12-13T10:11:00'],
  ['datetime-tz', '2026-12-13T10:11:12.500000000+01:00', '2026-12-13T10:11:12.5+01:00'],
  ['datetime-tz', '2026-12-13T10:11:12.000000000+00:00', '2026-12-13T10:11:12Z'],
  ['datetime-tz', '2026-12-13T10:11:12.000000000-05:30', '2026-12-13T10:11:12-05:30'],
  ['datetime-tz', '2026-12-13T10:11:12.000000000 Europe/London', '2026-12-13T10:11:12 Europe/London'],
  ['duration', 'PT0S', 'PT0S'],
  ['duration', 'P14D', 'P14D'],
  ['duration', 'PT1.500000000S', 'PT1.5S'],
  ['duration', 'P1Y2M3DT4H5M6S', 'P1Y2M3DT4H5M6S'],
];

describe('valueText', () => {
  it.each(GOLDEN)('renders a %s answered as %j as TypeDBLite writes it, %s', (valueType, answered, text) => {
    expect(valueText(valueType, answered)).toBe(text);
  });

  it('refuses an integer past the safe range that arrives as a number, which may have been rounded', () => {
    // 9007199254740993 read without its source text arrives as 9007199254740992.
    expect(() => valueText('integer', 9007199254740992)).toThrow(IntegerOutOfRangeError);
    expect(() => valueText('integer', 1.5)).toThrow(IntegerOutOfRangeError);
  });

  it('writes a whole double that the client read as a bigint as a double', () => {
    expect(valueText('double', 1152921504606846976n)).toBe(String(1152921504606846976) + '.0');
  });

  it('keeps an exact integer that arrives as a bigint or as digits', () => {
    expect(valueText('integer', 9007199254740993n)).toBe('9007199254740993');
    expect(valueText('integer', '9007199254740993')).toBe('9007199254740993');
  });

  it('leaves a datetime it does not recognise, and an unknown value type, as given', () => {
    expect(valueText('datetime', 'not a datetime')).toBe('not a datetime');
    expect(valueText('struct', { a: 1 })).toBe('{"a":1}');
    expect(valueText(undefined, 'plain')).toBe('plain');
  });
});
