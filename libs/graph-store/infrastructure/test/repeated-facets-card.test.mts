import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';
import { openSchemaDatabase } from '@typedblite/node-host';
import { SqliteEngine } from '@typedblite/runtime';

import {
  openGraphStore,
  readGraphStoreSchema,
  TypeDBLiteGraphRepository,
} from '../src/lib/typedblite-graph.repository.js';

/**
 * `node-facet` is owned with `@card(0..)` (Phase 03 of the TypeDB server adapter): TypeDB's `owns` allows one value by
 * default, so a node with two facets is refused at commit on a server. TypeDBLite does not enforce `@card`, so the
 * annotation must change nothing locally: a store written under the schema without it reopens under the schema with it.
 */
describe('the graph store schema with @card(0..) on node-facet', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('declares it, and TypeDBLite reports it only as information', async () => {
    expect(readGraphStoreSchema()).toMatch(/owns node-facet @card\(0\.\.\),/);
    const { database, report } = await openGraphStore();
    expect(report.diagnostics.every((diagnostic) => diagnostic.severity === 3)).toBe(true);
    await database.close();
  });

  it('reopens a store written without it and keeps every facet', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'graph-card-'));
    dirs.push(dir);
    const file = join(dir, 'graph-store.db');
    const before = readGraphStoreSchema().replace('owns node-facet @card(0..),', 'owns node-facet,');
    expect(before).toMatch(/owns node-facet,/);

    const old = await openSchemaDatabase({ name: 'graph-store', engine: new SqliteEngine(file) }, before);
    const oldRepository = new TypeDBLiteGraphRepository(old.database);
    await oldRepository.createGraph({ graphId: 'g', graphName: 'G' });
    const facets = [
      { name: 'kind', value: 'adr' },
      { name: 'status', value: 'accepted' },
    ];
    await oldRepository.addNode({ nodeId: 'a', graphId: 'g', label: 'A', facets });
    await old.database.close();

    const { database } = await openGraphStore({ engine: new SqliteEngine(file) });
    const repository = new TypeDBLiteGraphRepository(database);
    expect(await repository.nodesOf('g')).toEqual([{ nodeId: 'a', graphId: 'g', label: 'A', facets }]);
    await repository.addNode({ nodeId: 'b', graphId: 'g', label: 'B', facets });
    expect((await repository.nodesOf('g')).map((node) => node.facets)).toEqual([facets, facets]);
    await database.close();
  });
});
