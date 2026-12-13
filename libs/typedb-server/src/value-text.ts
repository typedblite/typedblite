/**
 * A value as TypeDB's HTTP API answers it, rendered to the text TypeDBLite's cells hold for the same value, so
 * `rowString` and `rowNumber` read one answer on both engines (ADR-019 D3). The table this follows was measured
 * against TypeDB 3.10.4 and the runtime in Phase 01; `test/value-text.test.ts` pins it.
 */
export function valueText(valueType: string | undefined, value: unknown): string {
  switch (valueType) {
    case 'integer':
      return integerText(value);
    case 'double':
      return doubleText(value);
    case 'decimal':
      return decimalText(String(value));
    case 'datetime':
    case 'datetime-tz':
      return datetimeText(String(value));
    case 'duration':
      return durationText(String(value));
    default:
      return typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value);
  }
}

/** An integer the adapter could not hold exactly: refused rather than answered as a different number. */
export class IntegerOutOfRangeError extends Error {
  public constructor(value: unknown) {
    super(
      `TypeDB answered an integer the adapter cannot hold exactly (it read ${String(value)}). ` +
        'An integer beyond ±9007199254740991 read as a JavaScript number may have lost precision.',
    );
    this.name = 'IntegerOutOfRangeError';
  }
}

/**
 * @privateRemarks
 * 🔴 The client reads an integer past the safe range as a `bigint`, from its digits (`parseExactJson`), so it is exact.
 * A `number` past the safe range can only come from somewhere that read the JSON without its source text, where
 * 9007199254740993 becomes 9007199254740992; it may be wrong, so it is refused (ADR-002 Decision 7).
 */
function integerText(value: unknown): string {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return value;
  throw new IntegerOutOfRangeError(value);
}

/** TypeDBLite writes a whole double with `.0` (`2.0`), as TypeQL does; JSON drops it. */
function doubleText(raw: unknown): string {
  // A whole double too large for a safe integer (`1152921504606846976`) reaches here as a `bigint`.
  const value = typeof raw === 'bigint' ? Number(raw) : raw;
  const text = String(value);
  return typeof value === 'number' && Number.isInteger(value) && !/e/i.test(text) ? `${text}.0` : text;
}

/** `12.30dec` is `12.3`, `-7.0dec` is `-7`, `0.0dec` is `0`. */
function decimalText(raw: string): string {
  let text = raw.replace(/dec$/, '');
  if (text.includes('.')) text = text.replace(/0+$/, '').replace(/\.$/, '');
  return text === '-0' ? '0' : text;
}

/** Nanoseconds trimmed to what is there (`.345000000` is `.345`, `.000000000` is gone); UTC as `Z`. */
function datetimeText(raw: string): string {
  const match = /^(.*T\d\d:\d\d:\d\d)(\.\d+)?(.*)$/.exec(raw);
  if (!match) return raw;
  const [, clock = '', fraction = '', zone = ''] = match;
  return `${clock}${trimFraction(fraction)}${zone === '+00:00' ? 'Z' : zone}`;
}

/** `PT1.500000000S` is `PT1.5S`. */
function durationText(raw: string): string {
  return raw.replace(/(\d+)(\.\d+)S$/, (_whole, seconds: string, fraction: string) => `${seconds}${trimFraction(fraction)}S`);
}

function trimFraction(fraction: string): string {
  const digits = fraction.replace(/^\./, '').replace(/0+$/, '');
  return digits === '' ? '' : `.${digits}`;
}
