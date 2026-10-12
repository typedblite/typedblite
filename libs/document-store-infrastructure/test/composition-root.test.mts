// 🔴 **Historical from 2026-09-01: there is no Jest in this repository any more.** The comments
// below argue for one runner over another — `tsx`/`node:test` against `ts-jest` — and that choice
// no longer exists: every suite runs under Vitest, with SWC supplying the `emitDecoratorMetadata`
// esbuild cannot and Node's real resolution supplying `node:sqlite`. The *reasoning* is kept
// because it is why the replacement had to satisfy both constraints at once, not because the
// split it describes is still real. See ADR-028.
/**
 * The `document-store` composition root, resolved under **tsx**.
 *
 * 🔴 **The runner is the point.** Nest resolves an untokenised constructor parameter from
 * `design:paramtypes`, which exists only where the compiler emits decorator metadata. ts-jest emits
 * it; **tsx/esbuild does not**. So a composition-root test written under Jest cannot catch this
 * class of defect at all — it emits the metadata that makes the bug disappear. In `graph-store`
 * that cost a **90-second timeout** rather than a failed assertion, because the child process died
 * while the hub's change stream kept the event loop alive.
 *
 * 🔴 **And it composes what the package's entry point exports**, which is the assertion.
 * `ScmRuntimeModule` was perfectly importable from inside its own app right up until a second root
 * needed it and could not reach it; importing the module's own file directly would pass while the
 * export was missing.
 *
 * 🔴 It reaches the barrel by **relative path** (`../src/index.js`) rather than by the package
 * specifier, and that is not a weaker assertion — it is the only one that works here.
 * `graph-store`'s guard uses `await import('@lean-agile-os/graph-store-infrastructure')` and is
 * fine, because everything that package reaches is CommonJS. This one reaches `typedblite-runtime`,
 * which is `"type": "module"` and imports **ESM-only `langium`**. A bare specifier resolves against
 * *this* package's `"type": "commonjs"`, compiles to CJS, and dies on `require('langium')` with
 * `ERR_PACKAGE_PATH_NOT_EXPORTED` — an error that names langium and neither of the two packages
 * actually in conflict. `fixtures/graph-store-node.mts` records the same trap from the other side.
 *
 * The property under test is unchanged: **the module must be reachable from `src/index.ts`**, which
 * is what a foreign root imports.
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
import { DOCUMENT_STORE_HANDLERS } from '../../application/src/lib/document-store-handlers.js';
import {
  AddDocumentCommand,
  GetDocumentQuery,
  SearchDocumentsQuery,
} from '../../application/src/lib/document-store-messages.js';
import { namespacedId } from '../../domain/src/lib/document.js';

/**
 * The module as the **barrel** exports it — `src/index.ts`, not its own file. If
 * `DocumentStoreRuntimeModule` ever stops being exported there, this fails, which is exactly what
 * happens to a foreign root.
 *
 * 🔴 **Dynamic `await import`, not a static named import**, and the difference is not stylistic.
 * This package is `"type": "commonjs"` and this file is ESM: a CJS `export *` barrel does not bind
 * through a **static** ESM named import — it fails with *"does not provide an export named
 * 'DocumentStoreRuntimeModule'"*, which reads like a missing export rather than a module-format
 * mismatch. `fixtures/graph-store-node.mts` records exactly that failure and answers it by
 * importing module files directly, which would lose the assertion. A dynamic import gets CJS
 * interop and keeps it.
 */
const entryPoint = async () => {
  const barrel = (await import('../src/index.js')) as Record<string, unknown>;
  const exported = barrel['DocumentStoreRuntimeModule'];
  assert.ok(
    exported,
    'DocumentStoreRuntimeModule is not exported from src/index.ts — a foreign root cannot reach it',
  );
  return exported as typeof import('../src/lib/document-store-runtime.module.js').DocumentStoreRuntimeModule;
};

const contextFor = async (options: Record<string, unknown>) => {
  const DocumentStoreRuntimeModule = await entryPoint();
  const moduleRef = await Test.createTestingModule({
    imports: [await DocumentStoreRuntimeModule.forRepository(options)],
  }).compile();
  const context = moduleRef.createNestApplication();
  await context.init();
  return context;
};

describe('DocumentStoreRuntimeModule composes from outside the context', () => {
  it('resolves every handler through the package entry point, with no undefined dependency', async () => {
    const context = await contextFor({ inMemory: true });

    try {
      for (const Handler of DOCUMENT_STORE_HANDLERS) {
        const handler = context.get(Handler) as Record<string, unknown>;
        assert.ok(handler, `${Handler.name} did not resolve at all`);

        // 🔴 Nest happily constructs a handler with an unresolved dependency and hands it back
        // looking fine; the failure only appears when something calls a method on it. Reading the
        // fields is what makes it eager.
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

  // Resolution is not use. A module can wire cleanly and still reach no repository.
  it('dispatches a command and a query through to the real repository', async () => {
    const context = await contextFor({ inMemory: true });

    try {
      const documentId = namespacedId('planning/composed/summary');
      await context.get(CommandBus).execute(
        new AddDocumentCommand({
          documentId,
          title: 'Composed',
          kind: 'summary',
          path: 'docs/planning/composed/summary.md',
          body: 'a body about convergence',
          facets: [],
          tags: [],
        }),
      );

      const found = await context.get(QueryBus).execute(new GetDocumentQuery(documentId));
      assert.equal(found?.title, 'Composed');
    } finally {
      await context.close();
    }
  });

  /**
   * 🔴 Search through the composed root, not only through the repository.
   *
   * The engine is constructed inside the module, so this is the only place that proves the module
   * hands the **same** engine to the database and to the repository. Two engines would write to one
   * store and search an empty index — and would return zero rows with no error, which is the exact
   * failure Phase 02 fixed in the change log.
   */
  it('searches what it just wrote, proving one engine reached both halves', async () => {
    const context = await contextFor({ inMemory: true });

    try {
      await context.get(CommandBus).execute(
        new AddDocumentCommand({
          documentId: namespacedId('planning/searchable/summary'),
          title: 'Searchable',
          kind: 'summary',
          path: 'docs/planning/searchable/summary.md',
          body: 'a body mentioning quiescence exactly once',
          facets: [{ name: 'status', value: 'accepted' }],
          tags: ['governance'],
        }),
      );

      const result = await context
        .get(QueryBus)
        .execute(new SearchDocumentsQuery({ text: 'quiescence' }));

      assert.equal(result.hits.length, 1);
      assert.equal(result.hits[0]?.title, 'Searchable');
      // The total travels the whole way out through the bus, not just out of the repository —
      // this test exists because a query that reaches only half the engine returns zero rows and
      // no error, and a total that stopped at the application boundary would be the same shape.
      assert.equal(result.total, 1);
    } finally {
      await context.close();
    }
  });

  /** The `mkdir` that lives in `apps/tooling/mvp/src/main.ts` for the other two contexts. */
  it('creates its own store directory, at .mvp/document-store', async () => {
    const root = await mkdtemp(join(tmpdir(), 'document-store-runtime-'));
    try {
      const context = await contextFor({ cwd: root });
      await context.close();

      assert.ok(existsSync(join(root, '.mvp', 'document-store')));
      assert.equal(existsSync(join(root, '.data')), false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('refuses to guess a location, and names every way to give it one', async () => {
    const DocumentStoreRuntimeModule = await entryPoint();

    await assert.rejects(
      () => DocumentStoreRuntimeModule.forRepository(),
      (error: Error) => {
        for (const alternative of ['cwd', 'storagePath', 'inMemory']) {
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
