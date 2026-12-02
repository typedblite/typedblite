import type { ProjectMarker } from '@devx-micro/project-marker';
import { Module, type DynamicModule } from '@nestjs/common';
import { CqrsToolRuntime } from '@devx-micro/app-runtime';
import { CommandBus, QueryBus } from '@nestjs/cqrs';

import { DataStoreRuntimeModule, type DataStoreRuntimeOptions } from './data-store-runtime.module.js';
import { operationsFor } from './data-store-tool.js';
import { DataStoreController } from './tool.controller.js';

/**
 * The HTTP transport's module.
 *
 * 🔴 **`CqrsToolRuntime` is a provider here**, built from the same buses and the same descriptor
 * list every other transport uses. The controller dispatches through it rather than reaching for
 * the buses itself, which is what makes "one dispatch path" true rather than aspirational — an
 * operation cannot behave differently over HTTP, because HTTP does not know how to dispatch.
 */
@Module({})
export class AppModule {
  public static async forWorkspace(
    options: DataStoreRuntimeOptions,
    root: string | undefined,
    marker?: ProjectMarker,
  ): Promise<DynamicModule> {
    return {
      module: AppModule,
      imports: [await DataStoreRuntimeModule.forWorkspace(options)],
      controllers: [DataStoreController],
      providers: [
        {
          provide: CqrsToolRuntime,
          inject: [CommandBus, QueryBus],
          useFactory: (commandBus: CommandBus, queryBus: QueryBus) =>
            new CqrsToolRuntime({
              commandBus,
              queryBus,
              // 🔴 The guarded list, so HTTP explains an unmarked directory exactly as the CLI does.
              operations: operationsFor(root, marker),
            }),
        },
      ],
    };
  }
}
