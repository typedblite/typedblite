import { describe, expect, it } from 'vitest';

import { TypeDBServerCell } from '../src/typedb-server-cell.js';

// Concept JSON as TypeDB 3.10.4 answered it in the TypeDB server workflow (Phase 01).
const ENTITY = { iid: '0x1e00000000000000000000', kind: 'entity', type: { kind: 'entityType', label: 'holder' } };
const RELATION = { iid: '0x1f00000000000000000000', kind: 'relation', type: { kind: 'relationType', label: 'pairing' } };
const attribute = (label: string, valueType: string, value: unknown) => ({
  kind: 'attribute',
  type: { kind: 'attributeType', label, valueType },
  value,
  valueType,
});

describe('TypeDBServerCell', () => {
  it('is a thing with TypeDB’s hex iid for an entity and a relation', () => {
    const entity = TypeDBServerCell.of(ENTITY);
    expect([entity.isEntity(), entity.isThing(), entity.isRelation(), entity.isAttribute()]).toEqual([true, true, false, false]);
    expect(entity.type).toBe('holder');
    expect(entity.iidHex).toBe('0x1e00000000000000000000');
    expect(entity.toString()).toBe('entity:holder:0x1e00000000000000000000');

    const relation = TypeDBServerCell.of(RELATION);
    expect([relation.isRelation(), relation.isThing()]).toEqual([true, true]);
    expect(relation.toString()).toBe('relation:pairing:0x1f00000000000000000000');
  });

  it('refuses a numeric iid on every kind, naming iidHex', () => {
    expect(() => TypeDBServerCell.of(ENTITY).iid).toThrow(/iidHex/);
    expect(() => TypeDBServerCell.of(attribute('s', 'string', 'x')).iid).toThrow(/iidHex/);
  });

  it('refuses a thing’s value, as TypeDBLite’s cells and the driver do', () => {
    const entity = TypeDBServerCell.of(ENTITY);
    expect(() => entity.asString()).toThrow("Cannot extract string from entity('holder')");
    expect(() => entity.asInteger()).toThrow('Cannot extract integer');
    expect(() => entity.asDouble()).toThrow('Cannot extract double');
    expect(() => entity.label).toThrow('Cannot extract label');
  });

  it('holds an attribute’s value as TypeDBLite’s text', () => {
    const decimal = TypeDBServerCell.of(attribute('price', 'decimal', '12.30dec'));
    expect([decimal.isAttribute(), decimal.isThing()]).toEqual([true, false]);
    expect(decimal.type).toBe('price');
    expect(decimal.asString()).toBe('12.3');
    expect(decimal.toString()).toBe('12.3');
    expect(decimal.asDouble()).toBe(12.3);
    expect(() => decimal.asInteger()).toThrow("Cannot extract integer from attribute('12.3')");
    expect(() => decimal.iidHex).toThrow(/iid/);
  });

  it('reads an integer with asInteger and a whole double only with asDouble, so rowNumber stays exact', () => {
    const integer = TypeDBServerCell.of(attribute('n', 'integer', 42));
    expect(integer.asInteger()).toBe(42);
    expect(integer.asString()).toBe('42');
    const double = TypeDBServerCell.of(attribute('d', 'double', 2));
    expect(double.asString()).toBe('2.0');
    expect(double.asDouble()).toBe(2);
    expect(() => TypeDBServerCell.of(attribute('b', 'boolean', true)).asDouble()).toThrow('Cannot extract double');
  });

  it('takes a value’s type from its value type', () => {
    const count = TypeDBServerCell.of({ kind: 'value', value: 2, valueType: 'integer' });
    expect([count.isValue(), count.type, count.asInteger()]).toEqual([true, 'integer', 2]);
  });

  it('reads a schema type by its label', () => {
    const type = TypeDBServerCell.of({ kind: 'entityType', label: 'holder' });
    expect([type.isType(), type.label, type.toString()]).toEqual([true, 'holder', 'type:holder']);
    expect(() => type.asString()).toThrow("Cannot extract string from type('holder')");
    expect(() => type.iidHex).toThrow(/iid/);
  });

  it('keeps a thing whose type TypeDB left out', () => {
    const untyped = TypeDBServerCell.of({ iid: '0x1e00000000000000000000', kind: 'entity', type: null });
    expect([untyped.isEntity(), untyped.type]).toEqual([true, '']);
  });
});
