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
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Test } from '@nestjs/testing';
import { GRAPH_REPOSITORY } from '../../application/src/lib/graph-repository.token.js';
import { GraphStoreApplicationModule } from '../../application/src/lib/graph-store-application.module.js';
import { GRAPH_STORE_HANDLERS } from '../../application/src/lib/graph-store-handlers.js';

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
