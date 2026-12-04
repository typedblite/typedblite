# Graph explorer test harness

A seeded store and a workspace for trying the TypeQLite graph explorer by hand.

```bash
node tools/explorer-harness/seed.mjs                # medium: ~600 things, ~1,900 relations
node tools/explorer-harness/seed.mjs --size small   # ~60 things, fits one screen
node tools/explorer-harness/seed.mjs --size large   # ~3,000 things, ~9,500 relations
```

The runtime must be built first (`npm run build`). The store is written to `store/explorer.db` (git-ignored) and
is the same every time for a given size.

## Try it

1. Press **F5** and pick **Explore a graph store (harness)**. A second VS Code window opens on this folder with the
   extension loaded from source and the installed TypeQLite extension turned off in it (the two register the same
   notebook type and settings, so the dev copy cannot activate beside it). (Or open this folder in a window that has the packaged `.vsix` installed.)
2. **Explorer: Open a Store…** > **A store file…** > `store/explorer.db`.
   (Choosing **a store in memory with the workspace's schema** gives the same schema with no data.)
3. Open `queries.tql`, put the cursor in a statement, press **Ctrl+Enter**, and open the **Graph** tab.
4. Right-click a node to expand it; double-click for its detail; use *TypeDBLite Schema* in the Explorer sidebar for
   the schema graph and to browse a type's instances.

## What is in the store

| Thing | Notes |
| ----- | ----- |
| `person`, `team`, `project`, `ticket`, `tag` | entities, each with a `@key` |
| `membership` (person–team), `mentoring` (person–person) | binary relations |
| `dependency` (ticket–ticket) | a relation between two things of one type |
| `ownership` (team, project, ticket), `review` (author, reviewer, subject) | relations with three roles |
| `assignment`, `tagging` | binary relations that fan out from a ticket |

Every relation has a `link-key` that makes it a distinct thing. `queries.tql` has statements that exercise each shape,
one past the 500-node cap, and one that is refused.

The explorer opens the file in **auto** mode, so a write you run is permanent. Re-run the seed script to put it back.
