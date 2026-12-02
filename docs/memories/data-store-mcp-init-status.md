# data-store: MCP, `init` and `status` — where we stopped (2026-12-02)

Three additions to the `data-store` binary, built in one session. Two are merged; the third is open and blocked on an unrelated e2e failure.

## State

| Piece | PR | State |
|---|---|---|
| `--mcp` / `--mcp --mcp-write`, an MCP server on stdio | [#156](https://github.com/typedblite/typedblite/pull/156) | merged (`950f5e1`) |
| `data-store init` (and a README note on tool names) | [#157](https://github.com/typedblite/typedblite/pull/157) | merged (`d3b7827`) |
| `data-store status` | [#158](https://github.com/typedblite/typedblite/pull/158), branch `feat/data-store-status`, commit `95ec2f8` | **open**: the quick gate passed, the full gate has not, CI and PR title have not been dispatched |

The local checkout was left on `main`, clean. `feat/data-store-status` exists locally and on the remote.

## The blocker

`npm run gate` fails at the VS Code e2e, on one case of 31:
`the Markdown preview colors TypeQLite code blocks in the theme, and again when it changes (ADR-010)`.
The preview still shows the old theme's colors (`#569cd6`) where the case expects `#c586c0`.

- **It is not #158's doing.** It fails identically on `main` with nothing from #158 in the tree, and #158 touches only `apps/data-store` and the changelog.
- **It passed twice earlier the same day**, in the full gates for #156 and #157.
- **Likely cause, unconfirmed:** `apps/vscode/e2e/run.ts` calls `downloadAndUnzipVSCode()` with no version, so the e2e runs the latest stable VS Code. 1.149.0 appeared in `apps/vscode/.vscode-test/` on 2026-12-02 at 09:51, and the failing runs use it. The maintainer's own installed `code` was 1.148.0 and they were about to update it. That install is independent of the e2e's download, so updating it does not change the result.
- **Steps never run on #158:** the clean-room install and the five-minute tour, which come after the e2e.
- **CI runs this e2e too**, probably on the same latest VS Code, so it may fail there. CI has to pass before #158 can merge.

## Pick up here

1. **Re-run the e2e on `main`**, from a clean tree: `npm exec nx -- run typeqlite-vscode:e2e --skip-nx-cache`. A display is already set (`DISPLAY=:0`); `xvfb-run` is not installed. If it passes now, the failure was the environment: re-run `npm run gate` on `feat/data-store-status`.
2. **If it still fails**, confirm the VS Code version is the cause by running the e2e against 1.148.0 (pass the version to `downloadAndUnzipVSCode` in `run.ts`). Then fix the preview case for 1.149, and pin the download so it cannot drift again. Do that in its own PR; it is not part of `status`.
3. **Finish #158:** full gate green, then `gh workflow run ci.yml --ref feat/data-store-status` and `gh workflow run pr-title.yml --ref feat/data-store-status`, and the PR description's test plan updated. Merge only when asked, with a merge commit ([merge-strategy](merge-strategy.md)).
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
- **CI and PR title are dispatch-only** and gate the merge through commit statuses; a PR is blocked until both pass on its head commit, again after every push.
- **Claude Code shows MCP tool names with underscores** (`document_search`), because tool names there may hold only letters, digits, underscores and hyphens. The server registers the dotted names. The README says so.
- **A spawned `--sidecar` waits on stdin forever** under `execFile`, so a test that spawns it hangs to the 30 s timeout. Drive it in process with the `sidecar()` helper in `test/transports.test.mts`.
- **A backtick inside a template literal ends it.** An error message in `main.ts` did that once and the build said `',' expected`.
- **Coverage:** a transport only reached through the spawned binary counts for nothing against the 80% floor, so each new transport also needs an in-process test.
