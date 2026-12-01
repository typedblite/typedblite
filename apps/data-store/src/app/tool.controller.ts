import {
  Body,
  Controller,
  Get,
  HttpException,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
// 🔴 A **value** import, and an explicit `@Inject` token below.
//
// `import type { CqrsToolRuntime }` erases the class at runtime, so the DI token is `undefined` and
// Nest reports "can't resolve dependencies of the DataStoreController (?)" — an error that names
// the controller and not the import. Nest's own message lists this as the first likely cause, and
// it was the cause. The explicit token is the same rule the handlers follow: tsx/esbuild emits no
// decorator metadata, so a bare typed parameter cannot be relied on either.
import { unwrap as unwrapEnvelope } from '@devx-micro/app-http';
import { CqrsToolRuntime } from '@devx-micro/app-runtime';

/**
 * HTTP transport — **generic dispatch, not a route per operation.**
 *
 * 🔴 `scm` and `skills` hand-write one route per operation, and that is right for them: each
 * fronts a single context with a handful of operations whose inputs are worth naming in a
 * signature. This app is a **composition root** over two contexts, and hand-writing its eleven
 * routes would declare every input shape a **third** time — after the descriptor's `validate` and
 * the message's constructor — with nothing keeping the three in step.
 *
 * So there is one route, and it dispatches through the **same `CqrsToolRuntime`** the CLI, REPL and
 * sidecar use. That is a stronger form of "one dispatch path" than a hand-written route achieves:
 * a new operation is reachable over HTTP the moment its descriptor exists, and cannot be reachable
 * on the CLI but missing here. See [ADR-027](../../../../../docs/architecture/adr-027-generic-http-dispatch-for-composition-roots.md).
 *
 * 🔴 **The envelope is unwrapped**, matching `scm` and `skills`: HTTP returns `data` alone and
 * reports failure as a status code. A caller reading `.data` from the CLI reads the body directly
 * here.
 */

/**
 * `@devx-micro/app-http`'s `unwrap`, with its failure re-thrown as **this** app's `HttpException`.
 *
 * 🔴 `@devx-micro/app-http` depends on `@nestjs/common` ^11, and this workspace runs Nest 12, so npm
 * installs a second copy for it. Nest's exception filter recognises an `HttpException` by class, and
 * an exception from the other copy is not one: every 400 and 404 went out as a 500. Re-throwing with
 * the same body and status keeps the mapping in one place (the package) and the class in this one.
 * It can go once the package takes `@nestjs/common` as a peer dependency.
 */
function unwrap(envelope: Parameters<typeof unwrapEnvelope>[0]): unknown {
  try {
    return unwrapEnvelope(envelope);
  } catch (error) {
    if (
      !(error instanceof HttpException) &&
      typeof (error as { getStatus?: unknown })?.getStatus === 'function' &&
      typeof (error as { getResponse?: unknown })?.getResponse === 'function'
    ) {
      const foreign = error as { getStatus(): number; getResponse(): string | object };
      throw new HttpException(foreign.getResponse(), foreign.getStatus());
    }
    throw error;
  }
}

@Controller('data-store')
export class DataStoreController {
  public constructor(
    @Inject(CqrsToolRuntime) private readonly runtime: CqrsToolRuntime,
  ) {}

  @Get('help')
  public help(): {
    operations: readonly { name: string; kind: string; summary: string }[];
  } {
    return { operations: this.runtime.listOperations() };
  }

  @Get('help/:operation')
  public helpFor(@Param('operation') operation: string): unknown {
    return unwrap(this.runtime.helpEnvelope(undefined, operation));
  }

  /**
   * 🔴 **`GET` is for queries only.** A command reached over `GET` is refused with **405**, because
   * `GET` must be safe — a caller cannot be allowed to change state by following a link, and a
   * crawler must not be able to write.
   *
   * The check reuses `descriptor.kind`, which is the same field that already chooses the bus. One
   * invariant, two enforcement points, no second list to keep in step.
   */
  @Get('operations/:operation')
  public async read(
    @Param('operation') operation: string,
    @Query() query: Record<string, unknown>,
  ): Promise<unknown> {
    const descriptor = this.runtime
      .listOperations()
      .find((candidate) => candidate.name === operation);
    if (descriptor && descriptor.kind === 'command') {
      throw new HttpException(
        {
          statusCode: 405,
          operation,
          code: 'METHOD_NOT_ALLOWED',
          message: `'${operation}' is a command; POST it. GET is reserved for queries, which cannot change state.`,
        },
        405,
      );
    }
    return unwrap(await this.runtime.dispatch(operation, parseQuery(query)));
  }

  @Post('operations/:operation')
  public async write(
    @Param('operation') operation: string,
    @Body() body: Record<string, unknown> | undefined,
  ): Promise<unknown> {
    return unwrap(await this.runtime.dispatch(operation, body ?? {}));
  }
}

/**
 * Query-string values are always strings; a descriptor's `validate` expects the types it declares.
 *
 * 🔴 **Only a value that is visibly structured is parsed** — one starting `{` or `[`. Everything
 * else stays a string.
 *
 * The tempting version runs `JSON.parse` on every value, and it is wrong: `?graphId=123` would
 * arrive as the **number** `123`, and every scalar in this app's surface is declared a string, so a
 * numeric-looking id would be rejected by the validation that exists to catch real mistakes. A
 * caller cannot see that coming from the URL they typed. Structured input goes in a `{…}` value or
 * in a `POST` body.
 */
function parseQuery(query: Record<string, unknown>): Record<string, unknown> {
  const parsed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(query)) {
    if (typeof value !== 'string') {
      parsed[key] = value;
      continue;
    }
    const trimmed = value.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
      parsed[key] = value;
      continue;
    }
    try {
      parsed[key] = JSON.parse(trimmed);
    } catch {
      parsed[key] = value;
    }
  }
  return parsed;
}
