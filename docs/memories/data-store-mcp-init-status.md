---
kind: memory
---

# data-store: MCP, `init` and `status` — where we stopped (2026-12-02)

Three additions to the `data-store` binary, built in one session, with the fixes they turned up. **All of it is merged** and `main` was clean at `e7ee9e4`. What is left is small and listed under "Pick up here".

## State

| Piece | PR | Merge commit |
|---|---|---|
| `--mcp` / `--mcp --mcp-write`, an MCP server on stdio | [#156](https://github.com/typedblite/typedblite/pull/156) | `950f5e1` |
| `data-store init` (and a README note on tool names) | [#157](https://github.com/typedblite/typedblite/pull/157) | `d3b7827` |
| `data-store status` | [#158](https://github.com/typedblite/typedblite/pull/158) | `2255847` |
| VS Code e2e fix for 1.149 | [#159](https://github.com/typedblite/typedblite/pull/159) | `e7e39eb` |
| README and comment: when the stores are created | [#160](https://github.com/typedblite/typedblite/pull/160) | `e5a1425` |
| flaky MCP transport test | [#161](https://github.com/typedblite/typedblite/pull/161) | `e4f584d` |
| refreshed these notes | [#162](https://github.com/typedblite/typedblite/pull/162) | `f476a60` |
| pin the e2e's VS Code to 1.149.0 | [#163](https://github.com/typedblite/typedblite/pull/163) | `e7ee9e4` |

`origin/docs/news-embedded-and-mobile` is a remote branch that is not from this work.

## Pick up here

1. **Not yet done:** the MCP server's read-only default has been tested through the SDK client and the spawned binary, not through a Claude Code session. The write tier was tried through Claude Code and worked.
2. **Not investigated:** the non-required `android emulator` CI job (`continue-on-error`) failed once, at `sync-demo:android-apk`, on #158's CI run, and passed on #159's and #163's. The separate `android build` job passed both times. Probably a flake.
3. **Open question from the maintainer:** they saw some `.typeqlite` files modified and did not know whether a test did it. The tree was clean when checked, and the e2e edits a temp copy of `e2e/workspace`, not the repository. They have not said which files. Ask, and compare them with git.

## What the fixes were

- **VS Code 1.149 broke an e2e case (#159).** `the Markdown preview colors TypeQLite code blocks in the theme, and again when it changes (ADR-010)` failed on `main` itself. 1.149 changed the Dark 2026 default theme: its `keyword` rule (`#ff7b72`) now also names `keyword.control`, in `#569cd6`, which beats Dark+'s `#c586c0`. The preview follows the theme files correctly; the case's colors, read by hand from 1.146, were stale. Proved by running the e2e against 1.148.0 (passes) and 1.149.0 (fails). The fix expects `#569cd6` for `match`, `isa` and `has`, and waits on the string's `#a5d6ff`, which only the fully resolved chain draws (a keyword's `#569cd6` is also what a half-loaded chain draws). The maintainer's own installed `code` has no bearing: the e2e downloads its own copy into `apps/vscode/.vscode-test/`. **Since #163 the e2e is pinned:** `VSCODE_VERSION` in `apps/vscode/e2e/run.ts` is `1.149.0`, and `TYPEQLITE_E2E_VSCODE` (a version, `stable` or `insiders`) tries another for one run. To move the pin, try the new version, re-read the preview case's colors from its theme files, then change the constant (`docs/development/testing.md`).
- **A flaky MCP test failed the Windows gate (#161).** The in-process helper in `test/transports.test.mts` wrote its requests, slept a fixed 300 ms, then closed the server's input. Opening the stores takes as long as the machine takes (1.7 s on that runner), so the input closed before the server had connected and the replies were lost. It had passed on four earlier CI runs. **Reproduced on Linux** by temporarily delaying the store open by 800 ms, which failed every test using the helper with the same `TypeError`; the helper now polls until each request id has a reply. The server was not at fault: piping all requests in at once and closing stdin returns every reply. The delay trick is the way to check any timing-dependent test here.
- **The stores are created by any command, not by their first use (#160).** The app opens both at start-up, so the first command other than `init` or `status` to run in a project creates both, even `--help` or a query, and they are never apart. The README and the `status` comment said otherwise until `status` was tried by hand in a fresh directory. A binary test pins it.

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
- **Dispatch each workflow once, then wait.** A new run lags in `gh run list` (it can be empty for a minute), and the list filtered by branch can stay empty; list recent runs without the filter instead. Dispatching again cancels the first CI run (the workflow's concurrency group), and its `report` job posts `error` statuses for it. That happened on #159.
- **The DCO app sometimes does not report, and a close and reopen retriggers it.** It is the hosted Probot app, and it stayed silent on several pushes and on newly opened PRs while every commit was signed off. The PR then shows `blocked`. `gh api -X PATCH .../pulls/<n> -f state=closed`, then `-f state=open`, made it report within seconds on #160 and #161. It changes no commits.
- **Fetch before merging `main` into a branch.** The maintainer may have used GitHub's "Update branch" already: on #160 the remote branch had a merge commit I did not have, and mine would have needed a force-push over it. Compare with `git log HEAD..origin/<branch>`, and take the remote tip if the trees match. Never force-push a branch with an open PR ([merge-strategy](merge-strategy.md)).
- **Claude Code shows MCP tool names with underscores** (`document_search`), because tool names there may hold only letters, digits, underscores and hyphens. The server registers the dotted names. The README says so.
- **A spawned `--sidecar` waits on stdin forever** under `execFile`, so a test that spawns it hangs to the 30 s timeout. Drive it in process with the `sidecar()` helper in `test/transports.test.mts`.
- **A backtick inside a template literal ends it.** An error message in `main.ts` did that once and the build said `',' expected`.
- **Coverage:** a transport only reached through the spawned binary counts for nothing against the 80% floor, so each new transport also needs an in-process test.
