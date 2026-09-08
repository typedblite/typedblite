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
import {
  CqrsToolRuntime,
  TOOL_EXIT_CODES,
  type ToolEnvelope,
} from '@lean-agile-os/cqrs-tool-runtime';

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

/** The envelope's `exitCode`, as an HTTP status. */
export function statusForExitCode(exitCode: number): number {
  switch (exitCode) {
    case TOOL_EXIT_CODES.usage:
      return 400;
    case TOOL_EXIT_CODES.conflict:
      return 409;
    case TOOL_EXIT_CODES.blocked:
      return 409;
    case TOOL_EXIT_CODES.notFound:
      return 404;
    case TOOL_EXIT_CODES.infrastructure:
      return 503;
    default:
      return 500;
  }
}

/**
 * Unwrap, or throw the failure as an HTTP error.
 *
 * 🔴 An unknown operation is **404**, not 400. A caller that asked for something this app does not
 * have has the wrong URL, and a 400 would read as "your input was malformed" — sending the reader
 * to check their body rather than their route.
 */
export function unwrap(envelope: ToolEnvelope): unknown {
  // 🔴 **A stopped sequence is neither of the other two, and must not fall through to either.**
  // Returning it as success would restate over HTTP the exact defect the third status was added to
  // end; letting it reach the error branch below would throw a 409 whose `code` and `message` are
  // both `undefined`, because an incomplete envelope carries no error body — and would discard
  // `data`, which is the half naming the step it stopped at and everything that ran before it.
  // That payload is how a caller resumes rather than starts again.
  if (envelope.status === 'incomplete') {
    throw new HttpException(
      {
        statusCode: statusForExitCode(envelope.exitCode),
        operation: envelope.operation,
        code: 'INCOMPLETE',
        message:
          'The sequence stopped before completing. `data` names the step it stopped at and the ' +
          'steps that ran; re-running the operation resumes from there.',
        data: envelope.data ?? {},
      },
      statusForExitCode(envelope.exitCode),
    );
  }
  if (envelope.status === 'success') {
    // `data` is genuinely absent for a command, and `undefined` would serialise to an empty body.
    // `{}` says "it worked and there is nothing to read", which is what the exit code says on the
    // CLI.
    return envelope.data ?? {};
  }
  const status =
    envelope.error?.code === 'UNKNOWN_OPERATION'
      ? 404
      : statusForExitCode(envelope.exitCode);
  throw new HttpException(
    {
      statusCode: status,
      operation: envelope.operation,
      code: envelope.error?.code,
      message: envelope.error?.message,
      ...(envelope.error?.details ? { details: envelope.error.details } : {}),
    },
    status,
  );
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
