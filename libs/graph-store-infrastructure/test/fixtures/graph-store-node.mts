/**
 * A `graph-store` node as its own OS process: real Nest CQRS context, real TypeDBLite store, real
 * replication against a hub.
 *
 * 🔴 This is what Goal 4 means by "proven". Every previous fixture drove the interpreter directly;
 * this one issues **Commands through the CommandBus** and reads through the **QueryBus**, so the
 * capability is exercised the way an application uses it rather than the way its tests do.
 *
 * 🔴 It lives in `graph-store`, not in `typedblite-runtime`, and that placement is not incidental.
 * Putting it beside the engine made Nx refuse the build outright:
 * `typedblite-runtime → graph-store-infrastructure → persistence-infrastructure → typedblite-runtime`.
 * The engine must not depend on a consumer to prove itself — the consumer proves the engine.
 */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { Test } from '@nestjs/testing';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
// 🔴 Defining modules by relative path, not the package barrel.
//
// `graph-store-application` is CommonJS and this file is ESM. A CJS package's named exports do not
// bind through an ESM `import`, and an `export *` barrel is worse — the failure is
// `does not provide an export named 'AddNodeCommand'`, which reads like a missing export rather
// than a module-format mismatch. This workspace already has that recorded; it cost the time again.
import {
  AddNodeCommand,
  CreateGraphCommand,
  ListNodesQuery,
} from '../../../application/src/lib/graph-store-messages.js';
import { GRAPH_REPOSITORY } from '../../../application/src/lib/graph-repository.token.js';
import { GraphStoreApplicationModule } from '../../../application/src/lib/graph-store-application.module.js';
import {
  openGraphStore,
  TypeDBLiteGraphRepository,
} from '../../src/lib/typedblite-graph.repository.js';
import {
  SqliteEngine,
  TypeDBLiteReplicator,
} from '@lean-agile-os/typedblite-runtime';

const [, , dbPath, hubUrl, prefix, expectText] = process.argv;
const expect = Number(expectText);

// The composition root holds the engine, so it can reach the change log the five-method port does
// not expose — ADR-018's boundary stays intact.
const engine = new SqliteEngine(dbPath);
const { database } = await openGraphStore({ engine });
const repository = new TypeDBLiteGraphRepository(database);

const moduleRef = await Test.createTestingModule({
  imports: [
    GraphStoreApplicationModule.withRepository({
      provide: GRAPH_REPOSITORY,
      useValue: repository,
    }),
  ],
}).compile();
const context = moduleRef.createNestApplication();
await context.init();
const commands = context.get(CommandBus);
const queries = context.get(QueryBus);

const replicator = new TypeDBLiteReplicator(engine.changeLog, hubUrl, 60);
const session = replicator.replicateContinuously({ direction: 'duplex' });

// Real Commands, not direct writes.
await commands.execute(new CreateGraphCommand({ graphId: 'shared', graphName: 'Shared' }));
await commands.execute(
  new AddNodeCommand({ nodeId: prefix, graphId: 'shared', label: prefix }),
);

const deadline = Date.now() + 10_000;
let nodes: Array<{ nodeId: string }> = [];
while (Date.now() < deadline) {
  nodes = [...((await queries.execute(new ListNodesQuery('shared'))) as Array<{ nodeId: string }>)];
  if (nodes.length >= expect) break;
  await new Promise((resolve) => setTimeout(resolve, 40));
}

await session.cancel();
await context.close();
process.stdout.write(JSON.stringify(nodes.map((n) => n.nodeId).sort()));
process.exit(nodes.length >= expect ? 0 : 1);
