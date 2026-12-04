import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { attributeIid, decodeIid, thingIid } from '../src/iid.js';

/** The iid codec: what `$x iid 0x…` and `iid($x)` round-trip through (match.feature L948). */
describe('iid', () => {
  it('writes an entity and a relation as a kind byte and eight id bytes', () => {
    assert.equal(thingIid(false, 0x1234), '0x1e0000000000001234');
    assert.equal(thingIid(true, 1), '0x1f0000000000000001');
  });

  it('decodes a thing iid, in either case and with or without the 0x', () => {
    assert.deepEqual(decodeIid(thingIid(false, 255)), { kind: 'thing', relation: false, id: 255 });
    assert.deepEqual(decodeIid('0X1F00000000000000FF'), { kind: 'thing', relation: true, id: 255 });
    assert.deepEqual(decodeIid('1e0000000000000007'), { kind: 'thing', relation: false, id: 7 });
  });

  it('round-trips an attribute by its type and value, including non-ASCII text', () => {
    for (const [type, value] of [['name', 'Alice'], ['nom', 'Zoë 😀'], ['n', 'a b']] as const) {
      assert.deepEqual(decodeIid(attributeIid(type, value)), { kind: 'attribute', type, value });
    }
  });

  it('refuses an attribute iid with no type, and a value that is empty has no NUL separator after it', () => {
    assert.equal(decodeIid('0x2000616c696365'), undefined);
    assert.deepEqual(decodeIid(attributeIid('name', '')), { kind: 'attribute', type: 'name', value: '' });
  });

  it('decodes to nothing for hex no concept has', () => {
    assert.equal(decodeIid('0x1e00000000001234567890'), undefined);
    assert.equal(decodeIid('0x1e1234'), undefined);
    assert.equal(decodeIid('0x99aa'), undefined);
    assert.equal(decodeIid('0xzz'), undefined);
    assert.equal(decodeIid('0x1e0'), undefined);
    assert.equal(decodeIid(''), undefined);
  });

  it('refuses an id too large to be a safe integer', () => {
    assert.equal(decodeIid('0x1effffffffffffffff'), undefined);
  });
});
