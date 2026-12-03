/**
 * A `graph-store` node that writes what Phase 03 added (ADR-016 D8): a node with **facets and a revision**, and an edge with a
 * **label**, through the Command bus, and reads them back through the Query bus once replication has delivered the other node's.
 *
 * Arguments: `<db> <hubUrl> <prefix> <expected nodes>`. The process named `alpha` draws the edge once both nodes have arrived.
 */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  AddNodeCommand,
  ConnectNodesCommand,
  CreateGraphCommand,
  GRAPH_REPOSITORY,
  GraphStoreApplicationModule,
  ListEdgesQuery,
  ListNodesQuery,
} from '@typedblite/graph-store-application';
import { openGraphStore, TypeDBLiteGraphRepository } from '@typedblite/graph-store-infrastructure';
import { SqliteEngine, TypeDBLiteReplicator } from '@typedblite/runtime';

const [, , dbPath, hubUrl, prefix, expectText] = process.argv;
const expect = Number(expectText);

const engine = new SqliteEngine(dbPath);
const { database } = await openGraphStore({ engine });
const repository = new TypeDBLiteGraphRepository(database);

const moduleRef = await Test.createTestingModule({
  imports: [GraphStoreApplicationModule.withRepository({ provide: GRAPH_REPOSITORY, useValue: repository })],
}).compile();
const context = moduleRef.createNestApplication();
await context.init();
const commands = context.get(CommandBus);
const queries = context.get(QueryBus);

const session = new TypeDBLiteReplicator(engine.changeLog, hubUrl, 60).replicateContinuously({ direction: 'duplex' });

await commands.execute(new CreateGraphCommand({ graphId: 'shared', graphName: 'Shared' }));
await commands.execute(
  new AddNodeCommand({
    nodeId: prefix,
    graphId: 'shared',
    label: prefix,
    facets: [{ name: 'owner', value: prefix }, { name: 'kind', value: 'adr' }],
    revision: `1-${prefix}`,
  }),
);

type Row = { nodeId: string };
const until = async (done: () => Promise<boolean>) => {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (await done()) return true;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  return false;
};
const nodes = async () => [...((await queries.execute(new ListNodesQuery('shared'))) as Row[])];
const edges = async () => [...((await queries.execute(new ListEdgesQuery('shared'))) as Array<{ edgeId: string }>)];

let ok = await until(async () => (await nodes()).length >= expect);
// The first prefix, alphabetically, draws the edge once both nodes are here; the other waits for it to arrive.
if (ok && prefix === 'alpha') {
  await commands.execute(
    new ConnectNodesCommand({ edgeId: 'alpha|extends|beta', sourceNodeId: 'alpha', targetNodeId: 'beta', label: 'extends' }),
  );
}
ok = ok && (await until(async () => (await edges()).length >= 1));
// 🔴 The drawer sees its own edge at once, and would cancel its session before the next push carried the edge to the hub: the other
// node would then wait for a change that was never sent. A short linger (the push interval is 60 ms) lets it travel.
if (prefix === 'alpha') await new Promise((resolve) => setTimeout(resolve, 2_000));

const sortedNodes = (await nodes()).sort((a, b) => (a.nodeId < b.nodeId ? -1 : 1));
await session.cancel();
await context.close();
process.stdout.write(JSON.stringify({ nodes: sortedNodes, edges: await edges().catch(() => []) }));
process.exit(ok ? 0 : 1);
