import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { After, Before, defineParameterType, setWorldConstructor, type IWorldOptions } from '@cucumber/cucumber';
import { ActorParameterType, ActorWorld, type Actor } from '@cucumber/screenplay';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataStoreRuntimeModule } from '@typedblite/data-store';

defineParameterType(ActorParameterType);

/**
 * The assembly every scenario runs against: the **real** composition root (`DataStoreRuntimeModule`) over **in-memory** document
 * and graph stores, reached through the **real** command and query buses. Nothing is mocked, so a scenario fails when a handler,
 * a repository or a schema does, and it runs in milliseconds because nothing leaves the process.
 *
 * Each scenario gets its own stores, so no scenario depends on another.
 */
export class StoresWorld extends ActorWorld {
  private application?: INestApplication;
  public commands!: CommandBus;
  public queries!: QueryBus;
  /** What the last `attempt` answered, or what it was refused with: see `attempt.ts`. */
  public answer: unknown;
  public refusal: unknown;
  /** A scratch project directory the documentation ingest reads from, made fresh for each scenario and removed after it. */
  public projectRoot!: string;

  public constructor(options: IWorldOptions) {
    super({ ...options, packageType: 'module' });
  }

  /** Who asks a question when a step names nobody: `Then the document … has the title …`. */
  public get observer(): Actor<StoresWorld> {
    return this.findOrCreateActor('Observer') as Actor<StoresWorld>;
  }

  /** Put a file in the scratch project, at a project-relative path. */
  public writeProjectFile(path: string, text: string): void {
    const full = join(this.projectRoot, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }

  public async open(): Promise<void> {
    this.projectRoot = mkdtempSync(join(tmpdir(), 'acceptance-project-'));
    const moduleRef = await Test.createTestingModule({
      imports: [
        await DataStoreRuntimeModule.forWorkspace({
          documents: { inMemory: true },
          graphs: { inMemory: true },
          docIngest: { root: this.projectRoot, namespace: 'acme' },
        }),
      ],
    }).compile();
    this.application = moduleRef.createNestApplication();
    await this.application.init();
    this.commands = this.application.get(CommandBus);
    this.queries = this.application.get(QueryBus);
  }

  public async close(): Promise<void> {
    await this.application?.close();
    if (this.projectRoot) rmSync(this.projectRoot, { recursive: true, force: true });
  }
}

setWorldConstructor(StoresWorld);

Before(async function (this: StoresWorld) {
  await this.open();
});

After(async function (this: StoresWorld) {
  await this.close();
});
