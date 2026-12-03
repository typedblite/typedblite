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

  public constructor(options: IWorldOptions) {
    super({ ...options, packageType: 'module' });
  }

  /** Who asks a question when a step names nobody: `Then the document … has the title …`. */
  public get observer(): Actor<StoresWorld> {
    return this.findOrCreateActor('Observer') as Actor<StoresWorld>;
  }

  public async open(): Promise<void> {
    const moduleRef = await Test.createTestingModule({
      imports: [await DataStoreRuntimeModule.forWorkspace({ documents: { inMemory: true }, graphs: { inMemory: true } })],
    }).compile();
    this.application = moduleRef.createNestApplication();
    await this.application.init();
    this.commands = this.application.get(CommandBus);
    this.queries = this.application.get(QueryBus);
  }

  public async close(): Promise<void> {
    await this.application?.close();
  }
}

setWorldConstructor(StoresWorld);

Before(async function (this: StoresWorld) {
  await this.open();
});

After(async function (this: StoresWorld) {
  await this.close();
});
