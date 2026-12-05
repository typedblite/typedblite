import { beforeEach, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { TypeDBLiteInterpreter } from '../src/interpreter.js';
import { DiagnosticCode, diagnosticOf } from '../src/diagnostics.js';

/**
 * `redefine` and `undefine` say what they could not do. Each row is a statement the schema below cannot take, the
 * diagnostic it answers with, and a fragment of the words, so a refusal that changes its meaning or loses its reason fails.
 */
const SCHEMA = [
  'define',
  'attribute name value string;',
  'attribute age value integer;',
  'attribute base @abstract;',
  'entity person owns name, plays friendship:friend;',
  'entity animal sub person;',
  'relation friendship relates friend;',
  'relation kinship sub friendship;',
].join(' ');

const REFUSED: ReadonlyArray<readonly [statement: string, code: string, words: RegExp]> = [
  ['redefine ghost value string;', DiagnosticCode.unknownType, /Unknown type 'ghost'.*nothing to redefine/],
  ['redefine person value string;', DiagnosticCode.valueTypeOnThing, /entity type and has no value type to redefine/],
  ['redefine base value string;', DiagnosticCode.notDefined, /no value type of its own to redefine/],
  ['redefine name value string;', DiagnosticCode.alreadyDefined, /already defined/],
  ['redefine person sub animal;', DiagnosticCode.notDefined, /no supertype to redefine/],
  ['redefine animal sub animal;', DiagnosticCode.cyclicHierarchy, /its own ancestor/],
  ['redefine friendship relates friend as nothing;', DiagnosticCode.notDefined, /specializes nothing/],
  ['redefine person owns age @card(0..1);', DiagnosticCode.notDefined, /nothing to redefine/],
  ['redefine person @abstract;', DiagnosticCode.notDefined, /no `@abstract` to redefine/],
  ['redefine ghost:friend label other;', DiagnosticCode.unknownType, /Unknown relation 'ghost'/],
  ['redefine friendship:nothing label other;', DiagnosticCode.unknownRole, /declares no role 'nothing' to rename/],
  ['define entity ghosty sub ghost;', DiagnosticCode.unknownType, /names a parent that is neither defined here nor already applied/],
  ['define entity person sub animal;', DiagnosticCode.cyclicHierarchy, /A type hierarchy has no cycles/],
  ['undefine sub animal from person;', DiagnosticCode.notDefined, /no defined 'person sub animal'/],
  ['undefine value string from age;', DiagnosticCode.notDefined, /no defined 'age value string', while the defined 'value' is 'integer'/],
  ['undefine value string from person;', DiagnosticCode.notDefined, /no defined 'person value string'/],
  ['undefine as friend from friendship relates friend;', DiagnosticCode.notDefined, /no defined 'friendship relates friend as friend'/],
  ['undefine @abstract from person;', DiagnosticCode.notDefined, /no defined `@abstract` to undefine/],
  ['undefine ghost;', DiagnosticCode.unknownType, /no defined type to undefine/],
];

describe('redefine and undefine refusals', () => {
  let engine: TypeDBLiteInterpreter;
  beforeEach(() => {
    engine = new TypeDBLiteInterpreter(':memory:');
    engine.define(SCHEMA);
  });

  for (const [statement, code, words] of REFUSED) {
    it(`${statement} is refused`, () => {
      assert.throws(
        () => engine.define(statement),
        (error: unknown) => {
          assert.equal(diagnosticOf(error)?.code, code);
          assert.match((error as Error).message, words);
          return true;
        },
      );
    });
  }

  it('renames a role, and a plays on it follows the new label', () => {
    engine.define('redefine friendship:friend label companion;');
    assert.doesNotThrow(() => engine.define('define entity pet plays friendship:companion;'));
    assert.throws(() => engine.define('define entity stray plays friendship:friend;'));
  });
});
