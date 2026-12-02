# data-store: MCP, `init` and `status` — where we stopped (2026-12-02)

Three additions to the `data-store` binary, built in one session. Two are merged; the third is open and blocked on an unrelated e2e failure.

## State

| Piece | PR | State |
|---|---|---|
| `--mcp` / `--mcp --mcp-write`, an MCP server on stdio | [#156](https://github.com/typedblite/typedblite/pull/156) | merged (`950f5e1`) |
| `data-store init` (and a README note on tool names) | [#157](https://github.com/typedblite/typedblite/pull/157) | merged (`d3b7827`) |
| the VS Code e2e fix for 1.149 | [#159](https://github.com/typedblite/typedblite/pull/159) | merged (`e7e39eb`) |
| `data-store status` | [#158](https://github.com/typedblite/typedblite/pull/158), branch `feat/data-store-status` | **open**: `main` is merged into it, so it carries the e2e fix. See the gate and CI state below |

## The VS Code e2e failure (fixed, #159)

The full gate failed at one e2e case, `the Markdown preview colors TypeQLite code blocks in the theme, and again when it changes (ADR-010)`, on `main` as well as on #158.

- **Cause:** VS Code 1.149 changed the Dark 2026 default theme. Its `keyword` rule (`#ff7b72`) now also names `keyword.control`, in `#569cd6`, which beats Dark+'s `#c586c0`. The preview follows the theme files correctly; the case's colors were read by hand from 1.146 and were stale. It passed on 1.148.0 and failed on 1.149.0, proved by running the e2e against each.
- **Fix:** the case expects `#569cd6` for `match`, `isa` and `has`, and its wait helper waits on the string's `#a5d6ff`, which only the fully resolved chain draws. Test-only.
- **Still true:** `apps/vscode/e2e/run.ts` calls `downloadAndUnzipVSCode()` with no version, so the e2e runs the latest stable VS Code, and the next theme change will break the case again. Pinning the version is worth doing as its own change, and has not been done. The case now fails on 1.148.
- The maintainer's own installed `code` has no bearing: the e2e downloads its own copy into `apps/vscode/.vscode-test/`.

## Pick up here

1. **Finish #158.** Its branch has `main` merged in. It needs the full gate green, then CI and PR title dispatched **once each**, and its description updated. Merge only when asked, with a merge commit ([merge-strategy](merge-strategy.md)).
2. **Dispatch each workflow once, then check the run list a few seconds later.** A new dispatch lags in `gh run list`; dispatching again cancels the first CI run (the workflow's concurrency group), and its `report` job posts `error` statuses. That happened on #159.
3. **Consider pinning the e2e's VS Code version**, as its own PR.
4. **Not yet done:** `status` has not been tried by hand in a fresh directory (`init` and the MCP server both were). The MCP server's read-only default has been tested through the SDK client and the spawned binary, not through a Claude Code session; the write tier was.
5. **Open question from the maintainer:** they saw some `.typeqlite` files modified and did not know whether a test did it. The tree was clean when checked, and the e2e edits a temp copy of `e2e/workspace`, not the repository. Ask which files, and compare them with git.

## Decisions made

- **MCP is stdio only.** An MCP server over HTTP was left out: the data-store HTTP transport has no authentication.
- **MCP is read-only unless asked.** The tier is each descriptor's `kind` (queries are reads), so a new command is write-tier without anyone listing it. `--mcp-write` alone exits 2.
- **Only a descriptor with an `inputSchema` can be a tool.** None of the store operations had one; all eleven do now, and specs in both application libraries prove each agrees with its `validate`. The schema type has no `description` field.
- **`init` and `status` are not operations.** They are handled in `main.ts`, because an operation is reachable over HTTP, the sidecar and MCP: an HTTP `init` would create a project in any directory a caller names, and `status` would report filesystem paths.
- **`init` is idempotent and never rewrites a marker.** It resolves the directory first (`basename('.')` is `.`), refuses a directory that does not exist, and writes a `.gitignore` in the marker directory that tracks `project.json` and ignores the stores.
- **`status` exits 0 for a project and 1 for none**, so `data-store status || data-store init` works. A missing marker and a damaged one are both "not initialised", with the marker package's own message as `problem`: the package gives them one error code.

## Gotchas found

- **`gh pr view` and `gh pr edit` fail** on this repository with a GraphQL error about Projects (classic). Use `gh api repos/typedblite/typedblite/pulls/<n>` (read) and `-X PATCH` with `-F body=@file` (edit); merge with `gh api -X PUT .../pulls/<n>/merge -f merge_method=merge`.
- **CI and PR title are dispatch-only** and gate the merge through commit statuses; a PR is blocked until both pass on its head commit, again after every push. The nine required contexts are DCO, conventional-commit, three Ubuntu gates (Node 22.16, 22, 24), the Windows gate, two Ubuntu clean rooms and the conformance report. The macOS legs are not required; GitHub sometimes cannot supply a macOS arm64 runner, and then they are cancelled and the run reports `failure` although every required check passed.
- **Claude Code shows MCP tool names with underscores** (`document_search`), because tool names there may hold only letters, digits, underscores and hyphens. The server registers the dotted names. The README says so.
- **A spawned `--sidecar` waits on stdin forever** under `execFile`, so a test that spawns it hangs to the 30 s timeout. Drive it in process with the `sidecar()` helper in `test/transports.test.mts`.
- **A backtick inside a template literal ends it.** An error message in `main.ts` did that once and the build said `',' expected`.
- **Coverage:** a transport only reached through the spawned binary counts for nothing against the 80% floor, so each new transport also needs an in-process test.
