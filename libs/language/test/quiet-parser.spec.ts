import { describe, expect, it, vi } from 'vitest';
import { EmptyFileSystem } from 'langium';
import { createTypeQLiteServices } from '../src/typeqlite-module.js';
import type { TypeQLiteFile } from '../src/generated/ast.js';

/**
 * Parsing writes nothing to the console. A program built on TypeDBLite owns its stdout: a CLI's output, a
 * language server's protocol.
 *
 * 🔴 chevrotain-allstar 0.5.1 (2026-12-08, inside Langium's `~0.5.0`) reports every ambiguous prediction with
 * `console.log`, unless the language is generated in production mode (`mode` in langium-config.json), when Langium
 * passes it a logger that drops them. 0.5.0 reported none of these, so the lockfile hid it, and every fresh install of
 * 1.1.0 printed "Ambiguous Alternatives Detected … inside <Pipeline>" before each query's answer. These are the
 * five-minute tour's queries, which did. Each gets a new parser: a prediction is reported once, then cached.
 */
const QUERIES = [
  'insert $b isa book, has title $t, has author $a, has status "to-read";',
  'match $b isa book, has title == $t;\nupdate $b has status "done";',
  'match $b isa book, has title $t, has author $a, has status $s;',
];

describe('the parser', () => {
  it.each(QUERIES)('writes nothing to the console while it parses %j', (query) => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    try {
      const { TypeQLite } = createTypeQLiteServices(EmptyFileSystem);
      const { parserErrors, lexerErrors } = TypeQLite.parser.LangiumParser.parse<TypeQLiteFile>(query);
      expect(lexerErrors).toEqual([]);
      expect(parserErrors).toEqual([]);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it('writes nothing to the console over a program that parses one query after another', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    try {
      const { TypeQLite } = createTypeQLiteServices(EmptyFileSystem);
      for (const query of [...QUERIES, ...QUERIES]) {
        expect(TypeQLite.parser.LangiumParser.parse<TypeQLiteFile>(query).parserErrors).toEqual([]);
      }
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});
