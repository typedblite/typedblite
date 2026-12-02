# @typedblite/data-store

One binary over the `document-store` and `graph-store` contexts. `data-store document.*` is
document-store's own surface and `data-store graph.*` is graph-store's: the app concatenates the two
operation lists and translates nothing, so an operation behaves the same on every transport.

```bash
npx nx build data-store
node apps/data-store/out/main.js --help                      # every operation
node apps/data-store/out/main.js graph.get --graph-id deps   # CLI: one shot, an exit code
node apps/data-store/out/main.js --repl                      # REPL
node apps/data-store/out/main.js --sidecar                   # newline-delimited JSON on stdio
node apps/data-store/out/main.js                             # HTTP: /api/data-store/help
```

Stores live beneath the project marker, at `<root>/.mvp/document-store` and `<root>/.mvp/graph-store`.
The root is found by walking up from the working directory, or set with `MVP_REPO_ROOT`. Outside a
project every operation is still listed, and running one explains that a project is needed.

Over HTTP, queries are `GET /api/data-store/operations/<name>` and commands are `POST` to the same
path; a command over `GET` is refused with 405.

Moved here from `lean-agile-os`, by way of `typedblite/ecosystem`, with its history. See the repository's [AGENTS.md](../../AGENTS.md).
