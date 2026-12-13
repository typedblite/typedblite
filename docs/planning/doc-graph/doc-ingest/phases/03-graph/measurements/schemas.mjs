// The graph schema before and after ADR-016 D8, for the measurements. `OLD` is what a store written before this phase holds and
// `NEW` is the schema with `node-facet`, `node-revision` and `edge-label`. Both are derived from the real schema file, so a
// measurement run after the schema changed still compares the file's own text, not a copy of it.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('../../../../../../..', import.meta.url)));
const file = readFileSync(join(ROOT, 'libs/graph-store/infrastructure/src/lib/graph-store.schema.typeqlite'), 'utf8');

const ATTRIBUTES = ['node-facet', 'node-revision', 'edge-label'];
const add = (text) =>
  text
    .replace('attribute edge-id, value string;', 'attribute edge-id, value string;\n# @personal-data: none\nattribute node-facet, value string;\n# @personal-data: none\nattribute node-revision, value string;\n# @personal-data: none\nattribute edge-label, value string;')
    .replace('    owns owning-graph-id,', '    owns owning-graph-id,\n    owns node-facet,\n    owns node-revision,')
    .replace('    owns edge-id @key,', '    owns edge-id @key,\n    owns edge-label,');

export const NEW = file.includes('node-facet') ? file : add(file);
// The old schema has none of the three, whether or not the real file has them yet.
export const OLD = file.includes('node-facet') ? stripOld(file) : file;

function stripOld(text) {
  let result = text;
  for (const name of ATTRIBUTES) {
    result = result.replace(new RegExp(`(?:#[^\\n]*\\n)*attribute ${name}, value string;\\n`, 'g'), '');
    result = result.replace(new RegExp(`\\n    owns ${name}(?: @card\\([^)]*\\))?(?=[,;])[,;]?`, 'g'), '');
  }
  return result;
}
