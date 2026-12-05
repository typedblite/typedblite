import { describe, expect, it } from 'vitest';
import { parseHelper } from 'langium/test';
import { SemanticTokensDecoder } from 'langium/lsp';
import { EmptyFileSystem } from 'langium';
import { createTypeQLiteServices } from '../src/typeqlite-module.js';
import type { TypeQLiteFile } from '../src/generated/ast.js';
import { semanticTokens } from './parse.js';

const { TypeQLite } = createTypeQLiteServices(EmptyFileSystem);

/**
 * The provider answers a whole-document, a range and a delta request, one at a time (a notebook asks for every cell
 * at once and the answers must not mix), and classifies every literal.
 */
const SCHEMA = ['define', 'attribute born, value datetime;', 'entity person, owns born;'].join('\n');

const open = async (text: string) => {
  const document = await parseHelper<TypeQLiteFile>(TypeQLite)(text, { validation: true });
  const provider = TypeQLite.lsp.SemanticTokenProvider;
  if (!provider) throw new Error('no provider');
  const textDocument = { uri: document.textDocument.uri };
  const decode = (tokens: Parameters<typeof SemanticTokensDecoder.decode>[0]) =>
    SemanticTokensDecoder.decode(tokens, provider.tokenTypes, document).map((token) => token.text);
  return { document, provider, textDocument, decode };
};

describe('semantic token requests', () => {
  it('answers a range with only the tokens inside it', async () => {
    const { document, provider, textDocument, decode } = await open(SCHEMA);
    const range = { start: { line: 2, character: 0 }, end: { line: 2, character: 100 } };
    const tokens = await provider.semanticHighlightRange!(document, { textDocument, range });
    const texts = decode(tokens);
    expect(texts).toContain('person');
    expect(texts).not.toContain('attribute');
    expect(texts).not.toContain('datetime');
  });

  it('answers a delta request, with the whole document when it does not know the previous result', async () => {
    const { document, provider, textDocument, decode } = await open(SCHEMA);
    const answer = await provider.semanticHighlightDelta!(document, { textDocument, previousResultId: 'unknown' });
    expect('data' in answer).toBe(true);
    expect(decode(answer as never)).toContain('person');
  });

  it('keeps simultaneous requests apart', async () => {
    const one = await open('define entity alpha;');
    const two = await open('define entity beta, owns alpha-name; attribute alpha-name, value string;');
    const [first, second] = await Promise.all([
      one.provider.semanticHighlight(one.document, { textDocument: one.textDocument }),
      two.provider.semanticHighlight(two.document, { textDocument: two.textDocument }),
    ]);
    expect(one.decode(first)).toContain('alpha');
    expect(one.decode(first)).not.toContain('beta');
    expect(two.decode(second)).toContain('beta');
    expect(two.decode(second)).not.toContain('alpha');
  });
});

describe('literals', () => {
  it('classifies each literal kind', async () => {
    const tokens = await semanticTokens(
      'match $e isa event, has when 2024-03-01T10:00:00, has day 2024-03-01, has ratio 1.5, has price 2.50dec, has big 12, has ok true, has label "x"; select $e;',
    );
    const typeOf = (text: string) => tokens.find((token) => token.text === text)?.type;
    expect(typeOf('2024-03-01T10:00:00')).toBe('number');
    expect(typeOf('2024-03-01')).toBe('number');
    expect(typeOf('1.5')).toBe('number');
    expect(typeOf('12')).toBe('number');
    expect(typeOf('true')).toBe('keyword');
    expect(typeOf('"x"')).toBe('string');
  });
});
