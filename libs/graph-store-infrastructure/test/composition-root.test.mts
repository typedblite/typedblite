// 🔴 **Historical from 2026-09-01: there is no Jest in this repository any more.** The comments
// below argue for one runner over another — `tsx`/`node:test` against `ts-jest` — and that choice
// no longer exists: every suite runs under Vitest, with SWC supplying the `emitDecoratorMetadata`
// esbuild cannot and Node's real resolution supplying `node:sqlite`. The *reasoning* is kept
// because it is why the replacement had to satisfy both constraints at once, not because the
// split it describes is still real. See ADR-028.
/**
 * The `graph-store` composition root, resolved under **tsx**.
 *
 * 🔴 **The runner is the point.** Nest resolves an untokenised constructor parameter from
 * `design:paramtypes`, which exists only where the compiler emits decorator metadata. ts-jest emits
 * it; **tsx/esbuild does not**. So a composition-root test written under Jest cannot catch this
 * class of defect at all — it emits the metadata that makes the bug disappear.
 *
 * That is not hypothetical. `AddNodeHandler`'s `private readonly eventBus: EventBus` resolved
 * perfectly in `graph-store-application`'s Jest spec and arrived `undefined` in the tsx-run
 * replication fixture: `TypeError: Cannot read properties of undefined (reading 'publish')`.
 *
 * 🔴 **And it must be fast.** That defect surfaced as a **90-second timeout**, not a failed
 * assertion — the child process died, but the hub's change stream kept the event loop alive until
 * the whole file timed out. A wiring failure should fail in a second and say what is unwired.
 */
import 'reflect-metadata';
import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { GRAPH_REPOSITORY } from '../../application/src/lib/graph-repository.token.js';
import { GraphStoreApplicationModule } from '../../application/src/lib/graph-store-application.module.js';
import { GRAPH_STORE_HANDLERS } from '../../application/src/lib/graph-store-handlers.js';
import {
  CreateGraphCommand,
  GetGraphQuery,
} from '../../application/src/lib/graph-store-messages.js';

/** A repository that records nothing — the wiring is what is under test, not the behaviour. */
const stubRepository = {
  createGraph: async () => undefined,
  addNode: async () => ({ diagnostics: [] }),
  connect: async () => undefined,
  findGraph: async () => undefined,
  nodesOf: async () => [],
  edgesOf: async () => [],
  deleteNode: async () => undefined,
};

describe('the graph-store composition root wires every handler', () => {
  it('resolves each handler with no undefined dependency', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        GraphStoreApplicationModule.withRepository({
          provide: GRAPH_REPOSITORY,
          useValue: stubRepository,
        }),
      ],
    }).compile();
    const context = moduleRef.createNestApplication();
    await context.init();

    try {
      for (const Handler of GRAPH_STORE_HANDLERS) {
        const handler = context.get(Handler) as Record<string, unknown>;
        assert.ok(handler, `${Handler.name} did not resolve at all`);

        // 🔴 The assertion that would have failed before Phase 03's fix. Nest happily constructs a
        // handler with an unresolved dependency and hands it back looking fine; the failure only
        // appears when something calls a method on it. Reading the fields is what makes it eager.
        for (const [property, value] of Object.entries(handler)) {
          assert.notEqual(
            value,
            undefined,
            `${Handler.name}.${property} is undefined — it is declared without an explicit ` +
              `@Inject token, and this runner emits no decorator metadata for Nest to read`,
          );
        }
      }
    } finally {
      await context.close();
    }
  });
});

/**
 * 🔴 **Composed the way an outside root composes it.**
 *
 * The import below goes through the **package entry point**, not a relative path, and that is the
 * assertion. `ScmRuntimeModule` lived in `apps/tooling/scm/src/app/` and was perfectly importable
 * from inside its own app right up until a second root needed it; a relative import here would
 * pass while the export was missing and prove nothing. F3's `data-store` will reach this module
 * exactly this way.
 */
describe('GraphStoreRuntimeModule composes from outside the context', () => {
  it('resolves every handler through the package entry point, with no undefined dependency', async () => {
    const { GraphStoreRuntimeModule } = await import(
      '@lean-agile-os/graph-store-infrastructure'
    );

    const moduleRef = await Test.createTestingModule({
      imports: [await GraphStoreRuntimeModule.forRepository({ inMemory: true })],
    }).compile();
    const context = moduleRef.createNestApplication();
    await context.init();

    try {
      for (const Handler of GRAPH_STORE_HANDLERS) {
        const handler = context.get(Handler) as Record<string, unknown>;
        assert.ok(handler, `${Handler.name} did not resolve at all`);
        for (const [property, value] of Object.entries(handler)) {
          assert.notEqual(
            value,
            undefined,
            `${Handler.name}.${property} is undefined after composing through the runtime module`,
          );
        }
      }
    } finally {
      await context.close();
    }
  });

  // Resolution is not use. A module can wire cleanly and still reach no repository — so drive a
  // command and a query through the real buses and read back what the command wrote.
  it('dispatches a command and a query through to the real repository', async () => {
    const { GraphStoreRuntimeModule } = await import(
      '@lean-agile-os/graph-store-infrastructure'
    );

    const moduleRef = await Test.createTestingModule({
      imports: [await GraphStoreRuntimeModule.forRepository({ inMemory: true })],
    }).compile();
    const context = moduleRef.createNestApplication();
    await context.init();

    try {
      const commandBus = context.get(CommandBus);
      const queryBus = context.get(QueryBus);

      await commandBus.execute(
        new CreateGraphCommand({ graphId: 'g-1', graphName: 'Composed' }),
      );
      const graph = await queryBus.execute(new GetGraphQuery('g-1'));

      assert.equal(graph?.graphName, 'Composed');
    } finally {
      await context.close();
    }
  });

  /**
   * 🔴 The `mkdir` that used to live in `apps/tooling/mvp/src/main.ts`.
   *
   * `node:sqlite` will not create a parent directory, and says only "unable to open database file"
   * when it is missing — no path, no hint. The directory below deliberately does not exist.
   */
  it('creates its own store directory, at .mvp/graph-store', async () => {
    const { GraphStoreRuntimeModule } = await import(
      '@lean-agile-os/graph-store-infrastructure'
    );

    const root = await mkdtemp(join(tmpdir(), 'graph-store-runtime-'));
    try {
      const moduleRef = await Test.createTestingModule({
        imports: [await GraphStoreRuntimeModule.forRepository({ cwd: root })],
      }).compile();
      const context = moduleRef.createNestApplication();
      await context.init();
      await context.close();

      // .mvp/graph-store, never .data/ — ADR-017 D3.
      assert.ok(existsSync(join(root, '.mvp', 'graph-store')));
      assert.equal(existsSync(join(root, '.data')), false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  /**
   * 🔴 The defect this module was written to remove: `openGraphStore` forwards `storagePath` only
   * when given one, and `TypeDBLiteDatabase.open` falls back to `':memory:'`. A root that forgot a
   * location got a store that accepted every write and lost all of them at exit, with no error.
   * Replacing that with a *different* silent default would have missed the point, so it refuses.
   */
  it('refuses to guess a location, and names every way to give it one', async () => {
    const { GraphStoreRuntimeModule } = await import(
      '@lean-agile-os/graph-store-infrastructure'
    );

    await assert.rejects(
      () => GraphStoreRuntimeModule.forRepository(),
      (error: Error) => {
        for (const alternative of ['cwd', 'storagePath', 'engine', 'inMemory']) {
          assert.ok(
            error.message.includes(alternative),
            `the message should name '${alternative}' as a way to satisfy it`,
          );
        }
        return true;
      },
    );
  });
});
