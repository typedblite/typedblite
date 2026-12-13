import type { TypeDbConcept } from './typedb-client.js';
import { valueText } from './value-text.js';

type CellKind = 'entity' | 'relation' | 'attribute' | 'value' | 'type';

/**
 * One concept of a TypeDB server's answer, with what TypeDBLite's own cells offer: what `rowString`,
 * `rowNumber`, `requiredRow*` and the stores read (ADR-019 D3).
 *
 * A thing carries TypeDB's own iid, so `$x iid 0x…` finds it again. An attribute's or a value's text is the text
 * TypeDBLite holds for the same value.
 *
 * @privateRemarks
 * 🔴 **`iid` throws on every cell.** TypeDBLite's numeric iid is a row id of its own store; a number made up per
 * process would mean nothing to the server, and no store reads it. Use `iidHex`.
 */
export class TypeDBServerCell {
  private constructor(
    private readonly kind: CellKind,
    /** The type label: a thing's type, an attribute's type, or a value's value type. */
    public readonly type: string,
    private readonly raw: string,
    private readonly hex: string | undefined,
  ) {}

  /** A cell from TypeDB's concept JSON. */
  static of(concept: TypeDbConcept): TypeDBServerCell {
    switch (concept.kind) {
      case 'entity':
      case 'relation':
        return new TypeDBServerCell(concept.kind, concept.type?.label ?? '', '', concept.iid);
      case 'attribute':
        return new TypeDBServerCell(
          'attribute',
          concept.type?.label ?? '',
          valueText(concept.valueType ?? concept.type?.valueType, concept.value),
          undefined,
        );
      case 'value':
        return new TypeDBServerCell('value', concept.valueType ?? '', valueText(concept.valueType, concept.value), undefined);
      default:
        // entityType, relationType, attributeType, roleType: a schema type, by label.
        return new TypeDBServerCell('type', concept.label ?? '', '', undefined);
    }
  }

  /** Whether this cell is a schema type. */
  isType(): boolean {
    return this.kind === 'type';
  }

  /** The type cell's label. Throws on any other kind: a thing has a `type`, not a `label`. */
  get label(): string {
    if (this.kind !== 'type') throw new Error(`Cannot extract label from ${this.kind}('${this.type}')`);
    return this.type;
  }

  /** Whether this cell is an entity. */
  isEntity(): boolean {
    return this.kind === 'entity';
  }

  /** Whether this cell is a relation. */
  isRelation(): boolean {
    return this.kind === 'relation';
  }

  /** Whether this cell is a thing, an entity or a relation. */
  isThing(): boolean {
    return this.kind === 'entity' || this.kind === 'relation';
  }

  /** Whether this cell is an attribute. */
  isAttribute(): boolean {
    return this.kind === 'attribute';
  }

  /** Whether this cell is a value: the result of an expression or a reducer. */
  isValue(): boolean {
    return this.kind === 'value';
  }

  /** Always throws: a TypeDB server has no numeric iid to give. Read `iidHex`. */
  get iid(): number {
    throw new Error(`Cannot extract a numeric iid from ${this.kind}('${this.type}') on a TypeDB server: read iidHex`);
  }

  /**
   * A thing's iid as TypeDB answered it, `0x…`, what `$x iid …` matches.
   *
   * @throws on an attribute, whose iid TypeDB's answers do not carry, and on a value or a type, which have none.
   */
  get iidHex(): string {
    if (this.hex !== undefined) return this.hex;
    throw new Error(`Cannot extract iid from ${this.kind}('${this.type}') on a TypeDB server`);
  }

  private valueOrThrow(as: string): string {
    if (this.kind !== 'attribute' && this.kind !== 'value') {
      throw new Error(`Cannot extract ${as} from ${this.kind}('${this.type}')`);
    }
    return this.raw;
  }

  /**
   * An attribute's or value's text, as TypeDBLite holds it.
   *
   * @throws on a thing or a type, which have no string value.
   */
  asString(): string {
    return this.valueOrThrow('string');
  }

  /**
   * An attribute's or value's integer. It throws rather than coercing, as TypeDBLite's cells do, so `rowNumber`
   * falls through to `asDouble` for a double.
   */
  asInteger(): number {
    const raw = this.valueOrThrow('integer');
    if (!/^-?\d+$/.test(raw)) throw new Error(`Cannot extract integer from attribute('${raw}')`);
    return Number.parseInt(raw, 10);
  }

  /** An attribute's or value's number as a double. Throws on a value that is not a number. */
  asDouble(): number {
    const raw = this.valueOrThrow('double');
    const value = Number.parseFloat(raw);
    if (Number.isNaN(value)) throw new Error(`Cannot extract double from attribute('${raw}')`);
    return value;
  }

  /** A stable rendering: `type:<label>`, `<kind>:<type>:<iid>` for a thing, the text for an attribute or a value. */
  toString(): string {
    if (this.kind === 'type') return `type:${this.type}`;
    if (this.hex !== undefined) return `${this.kind}:${this.type}:${this.hex}`;
    return this.raw;
  }
}
