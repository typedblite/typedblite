# Acceptance features (`acceptance`)

Cucumber features for **every domain command and query** of the stores, written as **Screenplay** with
[`@cucumber/screenplay`](https://github.com/cucumber/screenplay.js). Private: it is not published.

```
npm exec nx -- run acceptance:test      # the guard, then every feature (about a second)
npm run check-acceptance                # the guard alone
TYPEDB_URL=http://localhost:8000 npm exec nx -- run acceptance:test-server   # the same features, stores on a TypeDB server
```

`test-server` keeps both stores on the TypeDB server at `TYPEDB_URL` (`TYPEDB_USERNAME` and `TYPEDB_PASSWORD` default to
`admin` and `password`), one new database per scenario, deleted after it ([ADR-019](../../docs/architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md)).
It fails rather than falls back when no server is named. Scenarios tagged `@change-log` need full-text search or compaction,
which a server refuses, so they run only locally; scenarios tagged `@typedb-server` check that refusal, so they run only on a
server. CI runs it in `.github/workflows/typedb-server.yml`, nightly and by hand.

## The rule

> **Every command and query ships with a feature.** A new `*Command` or `*Query` class in an application library's
> `*-messages.ts` is not finished until it has a feature file and a Screenplay action for it.

The rule is enforced, not requested. [`tools/check-acceptance.mjs`](../../tools/check-acceptance.mjs) reads each application
library's messages file and fails, naming the class, when there is no `features/<context>/<name>.feature` with a Scenario, or no
action in `features/support/<context>.ts` that dispatches it. It runs first in `acceptance:test`, so the gate and CI stop on it.

The file name is the class name without `Command` or `Query`, in kebab case: `AddDocumentCommand` is
`features/document-store/add-document.feature`, `ListEdgesQuery` is `features/graph-store/list-edges.feature`.

## What a scenario runs against

The **real** composition root (`DataStoreRuntimeModule`) over **in-memory** document and graph stores, reached through the
**real** command and query buses. Nothing is mocked: a scenario fails when a handler, a repository or a schema does. Each
scenario gets its own stores. This is the *Domain* assembly of the Screenplay library's terms; the same scenarios can later
run through a transport (the CLI, HTTP) by swapping the actions, which is why the steps never name one.

## Layout

```
features/
  document-store/*.feature         one per command or query, in the domain's words
  document-store/*.steps.ts        one-line steps: they hand an actor an action
  graph-store/…
  support/
    world.ts                       the world: the buses over fresh in-memory stores, and the {actor} parameter type
    attempt.ts                     try an action and remember the answer or the refusal
    document-store.ts, graph-store.ts   the actions: a command or query dispatched, one function each
```

- **A step is a one-liner.** `When('{actor} adds the document {string}', (actor, id) => actor.attemptsTo(attempt(addDocument({ id }))))`.
  The command or query is dispatched in an action under `support/`, never in a step.
- **Use `attempt` for anything that can be refused**, and assert with `the store refuses it, saying "…"`. A refusal is the domain's
  answer, so it is data in the scenario, not an exception that fails the run.
- **A `Then` that names nobody** asks as the world's `observer`.
- **Test the refusal, not only the success.** Each command has at least one scenario for what the store must say no to.
- **Prove a scenario can fail.** Disable the handler it covers (in the library's built `out/`) and see the scenario go red.

## Adding a command or query

1. Write `features/<context>/<name>.feature`: one Scenario for the behaviour, one for each refusal.
2. Add the action to `features/support/<context>.ts`, dispatching the new class.
3. Add steps in `features/<context>/<context>.steps.ts`, in the domain's words.
4. `npm exec nx -- run acceptance:test`. If you skipped 1 or 2, the guard says which.

A new context (for instance `doc-ingest`) adds `features/<context>/` and `features/support/<context>.ts`, and its
`libs/<context>/application` messages are picked up by the guard on their own.

## How it runs

`cucumber.mjs` loads the support and step files; the `test` target preloads `tsx` (`node --import tsx`), so they are plain
TypeScript. They contain **no decorators**: the Nest handlers they drive are the libraries' built `out/`, where `tsc` has already
emitted the decorator metadata, so the target depends on `data-store:build`.
