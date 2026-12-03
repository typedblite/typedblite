---
kind: summary
status: in-progress
feature: doc-ingest
phase: 04-vscode
---

# Phase 04 — Summary

## Decisions

1. **The extension names the project with `--root`.** `SidecarClient` accepts a command and arguments only, so the data-store
   binary takes `--root <directory>` after `--sidecar`, `--mcp` or `--repl` and treats it as `DATA_STORE_ROOT`.
