# @typedblite/data-store

One binary over the **document store** and the **graph store**. It stores documents (with full-text
search) and graphs (nodes and directed edges) in embedded SQLite files beneath your project, and
exposes the same seventeen operations over five transports: a one-shot CLI, a REPL, a newline-delimited
JSON sidecar, an HTTP API and an MCP server for agents.

```bash
npx nx build data-store
cd my-project                                   # a directory with a .data/project.json (see below)
node apps/data-store/out/main.js graph.create --json '{"graph":{"graphId":"deps","graphName":"Deps"}}'
node apps/data-store/out/main.js graph.get --graph-id deps
```

- [Requirements](#requirements)
- [Concepts](#concepts)
- [Setting up a project](#setting-up-a-project)
- [Transports](#transports)
- [Operations](#operations)
- [Results, errors and exit codes](#results-errors-and-exit-codes)
- [Where the data lives](#where-the-data-lives)
- [Configuration](#configuration)
- [Architecture](#architecture)
- [Using it from code](#using-it-from-code)
- [Development](#development)
- [Troubleshooting](#troubleshooting)

## Requirements

- Node.js 22.16 or later (the stores use `node:sqlite`).
- A project directory containing `.data/project.json`, or `<directory>/project.json` for the marker
  directory you choose ([Setting up a project](#setting-up-a-project)). Without one every operation is still listed, but
  running one fails with an explanation ([Setting up a project](#setting-up-a-project)).

## Concepts

**One surface, two contexts.** `document.*` operations belong to the document store and `graph.*`
operations to the graph store. The app concatenates the two lists and translates nothing, so an
operation has the same arguments, validation, result and exit code on every transport.

**Commands and queries.** Each operation is a *command* (changes state) or a *query* (reads). The
kind chooses the bus the request goes to, and over HTTP it chooses the method: queries are `GET` or
`POST`, commands are `POST` only.

**The project root.** The app walks up from the working directory looking for a marker directory
(`.data` unless you choose another) with a `project.json`. That directory is the project root, and both stores live beneath it.

## Setting up a project

A project is a directory with a marker file. Create it in the project root:

```bash
data-store init                      # the working directory
data-store init ../my-project        # another existing directory
data-store init --project my-project # a name other than the directory's
```

It prints one JSON line: the `root`, the `project` name, the `markerFile`, whether it was `created`, and
whether it wrote the marker directory's `.gitignore`. Then every other command works from that
directory or any below it.

- **It is safe to run twice.** An existing marker is left exactly as it is, even with a different
  `--project`, because the name is free text you may have edited. A damaged marker is refused, not
  repaired.
- **It does not create the directory** it marks: a typo in the path fails (exit 2) instead of building
  a tree.
- **It writes `<marker directory>/.gitignore`** that ignores the stores and tracks `project.json`, so a
  checkout stays a project and the SQLite files stay out of version control. An existing one is not
  touched.
- **A directory name with spaces or a colon** cannot be a project name; pass `--project`.
- **`DATA_STORE_MARKER_DIR`** chooses the marker directory, as it does for every command.
- **It is a command-line command only.** It is not an operation, so it is not on the HTTP, sidecar or
  MCP transports: a caller there cannot create a project in a directory it names.

### Checking a project

```bash
data-store status                 # the working directory
data-store status ../my-project   # another existing directory
```

It prints one JSON line. For a project: `initialised: true`, the `root`, the `project` name, the
`markerVersion`, the `markerFile`, and whether each of the two `stores` exists yet. Neither `init` nor
`status` creates them: the first other command to run in the project does, both together, even
`--help` or a query. For anything else: `initialised: false`, the `directory` and the `problem`, which is
the marker package's own explanation, for a missing marker and a damaged one alike.

The exit code is 0 for a project and 1 for none, so a script can write
`data-store status || data-store init`. Like `init` it is a command-line command only: it reports
filesystem paths, which an HTTP or MCP caller has no business reading. It resolves the project the way
every operation does (`DATA_STORE_ROOT`, then the working directory, walking up), so it names the
project an operation would use.

By hand, a project is a file:

```bash
mkdir -p .data
echo '{"version":1,"project":"my-project"}' > .data/project.json
```

The root is the nearest ancestor of the working directory that holds `.data`.

### Using another marker directory

`.data` is the default, not the only choice. Name another directory with `DATA_STORE_MARKER_DIR` (or the
`markerDirectory` option, [from code](#using-it-from-code)) and the app looks for, and keeps its stores
beneath, that directory instead:

```bash
mkdir -p .acme
echo '{"version":1,"project":"my-project"}' > .acme/project.json
DATA_STORE_MARKER_DIR=.acme data-store graph.create --json '{"graph":{"graphId":"deps","graphName":"Deps"}}'
# the stores are now .acme/document-store and .acme/graph-store
```

- The value is **one plain directory name**: not a path, not `.` or `..`, no whitespace at either end.
  Anything else is refused by name (`Invalid marker directory "a/b" (from DATA_STORE_MARKER_DIR): …`)
  and the app exits 1.
- The choice is **exclusive**. With `DATA_STORE_MARKER_DIR=.acme`, a directory marked only with `.data`
  is not a project, and the reverse. Two tools that share a marker directory accept each other's
  projects, so pick one name per kind of project and keep to it. An empty value counts as unset.
- Set it for every run against that project, including the HTTP server, since it decides where the
  stores are. A store opened under one marker directory is not visible under another.
- The marker file is the same, `{"version":1,"project":"<name>"}`. The project name must be
  non-empty with no whitespace and no colon, so it can namespace document ids.

To skip the search and name the root directly, set `DATA_STORE_ROOT` to the directory:

```bash
DATA_STORE_ROOT=/path/to/project node apps/data-store/out/main.js graph.get --graph-id deps
```

In a directory with no project, `--help` still lists every operation, and running one fails:

```text
`graph.get` needs a project, and this directory is not one: there is no .data/project.json here or in any parent.
Run `data-store init` in the project root, or create .data/project.json containing {"version":1,"project":"<name>"}.
```

The message names the marker directory it looked for, so with another marker directory it names that
one.

That is deliberate: dropping the operations would turn a setup problem into "unknown operation" and
send you looking for a typo.

## Transports

Which transport runs is decided by the first argument.

| You run | Transport | Lifetime |
|---|---|---|
| `main.js <operation> [arguments]` | CLI (one operation) | exits with the result's exit code |
| `main.js --repl` | interactive REPL | until `exit` or `quit` |
| `main.js --sidecar` | newline-delimited JSON on stdin and stdout | until stdin closes |
| `main.js --mcp` | MCP server on stdio, read-only; add `--mcp-write` for the commands | until stdin closes |
| `main.js` (no arguments) | HTTP API | until stopped |
| `main.js --help` | operation list | exits |

An unrecognised `--flag` in first position is refused (`data-store: unknown mode '--bogus'`, exit 2)
rather than falling through to the HTTP server, so a misspelling cannot start a server that never
exits. `--cli` is accepted and ignored, because `npm run data-store -- <operation>` passes it.

When installed from npm, the same binary is `data-store`.

### CLI

```bash
data-store <operation> [--key value ...] [--json '{...}'] [--json-file <path>]
```

Scalar inputs are flags named after the operation's keys: `--graph-id deps`, `--document-id demo:a`.
Operations that take an object (`document.add`, `graph.create` and others) take it as JSON, inline
with `--json` or from a file with `--json-file`. Output is one JSON envelope on stdout.

```bash
data-store document.add --json-file ./hello.json
data-store document.search --json '{"criteria":{"text":"quiescence"}}'
data-store graph.node.list --graph-id deps
```

### REPL

`--repl` opens a prompt that accepts the same lines as the CLI (`graph.get --graph-id deps`), plus
`help` (prints the operation list), `exit` and `quit`.

### Sidecar

`--sidecar` reads one JSON request per line from stdin and writes one JSON envelope per line to
stdout, in order. A failing request produces an error envelope and the stream carries on, so a driver
can keep one process open for a whole session.

```bash
printf '%s\n' \
  '{"operation":"graph.get","input":{"graph-id":"deps"}}' \
  '{"operation":"nope"}' | data-store --sidecar
```

```json
{"schemaVersion":"1.0.0","correlationId":"…","operation":"graph.get","kind":"query","status":"success","exitCode":0,"data":{"graphId":"deps","graphName":"Deps"}}
{"schemaVersion":"1.0.0","correlationId":"…","operation":"nope","kind":"system","status":"error","exitCode":2,"error":{"code":"UNKNOWN_OPERATION","message":"Unknown operation 'nope'"}}
```

`input` takes the same keys as the CLI: `"graph-id"` for the scalar operations, `"graph"`,
`"document"` and so on for the object ones.

### MCP

`--mcp` serves the [Model Context Protocol](https://modelcontextprotocol.io) on stdio, so an agent can
search documents and read graphs. Each operation is a tool, under the name it has everywhere else
(`document.search`, `graph.node.list`), with the input schema its descriptor declares, and a call runs
through the same dispatch as the CLI: the same validation, the same errors, the same stores. Some
clients, Claude Code among them, show the names with underscores (`document_search`), because tool
names there may hold only letters, digits, underscores and hyphens. The server registers the dotted
names, and the client maps its own spelling back.

```bash
claude mcp add data-store -- data-store --mcp
```

or, in any client's configuration (from a checkout, use `node apps/data-store/out/main.js` as the command):

```json
{ "mcpServers": { "data-store": { "command": "data-store", "args": ["--mcp"] } } }
```

The client starts it from the project's directory, which is how the marker is found; set
`DATA_STORE_ROOT` in the entry's `env` if it does not, or pass `--root <directory>` (`--mcp --root /path/to/project`), which
sets `DATA_STORE_ROOT` for that process. `--root` is accepted after `--sidecar`, `--mcp` and `--repl`; a client that starts the
process and cannot set its working directory or environment (the VS Code extension) uses it.

**It is read-only unless you ask.** A store holds real documents, so `--mcp` offers the seven queries
(`document.get`, `document.list`, `document.search`, `graph.get`, `graph.list`, `graph.node.list`, `graph.edge.list`) and refuses a
command by name. `--mcp --mcp-write` offers all seventeen. The line is each operation's `kind`, so a
command added later is write-tier without anyone remembering to list it. `--mcp-write` alone is
refused (exit 2): it is a tier, not a mode.

A failed call is an error result whose text is JSON with the operation's `code` and `message`
(`INVALID_INPUT`, and so on), as in the other transports. stdout carries the protocol and nothing
else; a start-up failure is written to stderr. Only stdio is served: there is no MCP over HTTP.

### HTTP

With no arguments the app serves on port 3400 (`DATA_STORE_PORT` changes it, `0` picks a free one) and
logs the address:

```text
data-store is serving on: http://localhost:3400/api/data-store/help
```

| Method and path | Purpose |
|---|---|
| `GET /api/data-store/help` | every operation: `name`, `kind`, `summary` |
| `GET /api/data-store/help/<operation>` | one operation |
| `GET /api/data-store/operations/<operation>?key=value` | run a **query** |
| `POST /api/data-store/operations/<operation>` | run a query or a **command**; the JSON body is the input |

```bash
curl 'localhost:3400/api/data-store/operations/graph.get?graph-id=deps'
# {"graphId":"deps","graphName":"Deps"}

curl -X POST localhost:3400/api/data-store/operations/graph.create \
  -H 'content-type: application/json' \
  -d '{"graph":{"graphId":"deps","graphName":"Deps"}}'
```

Differences from the other transports:

- **The envelope is unwrapped.** HTTP returns the operation's `data` alone and reports failure as a
  status code. A command that returns nothing answers `{}`.
- **`GET` on a command is refused with 405** (`METHOD_NOT_ALLOWED`), so following a link can never
  change state. An unknown operation is a 404.
- **Query-string values are strings.** A value is parsed as JSON only when it starts with `{` or `[`.
  `?graph-id=123` is the string `"123"`, which is what the operations expect. Send anything
  structured in a `POST` body.

> **Security.** The HTTP transport has no authentication, and it listens without a host argument, so
> on all interfaces. Run it on a trusted machine or behind a firewall or proxy, never on an open
> network.

## Operations

Eleven operations. Every input is validated before anything runs, and a bad one is refused with
`INVALID_INPUT` naming the field (`facets[1].value`, not "invalid input"). The message says what
arrived (`a number`, `an array`, `nothing`) but never echoes it, because document bodies can be large
and are replicated.

| Operation | Kind | Input | Result (`data`) |
|---|---|---|---|
| `document.add` | command | `document` | none |
| `document.get` | query | `document-id` | the document, or nothing |
| `document.remove` | command | `document-id` | none |
| `document.update` | command | `document` | `{ changed, revision }` |
| `documentation.ingest` | command | `path` | the ingest report |
| `document.list` | query | none of `kind`, `path-prefix`, `limit`, `offset` required | `{ documents, total, limit, offset }` |
| `document.search` | query | `criteria` | `{ hits, total, limit }` |
| `graph.create` | command | `graph` | none |
| `graph.get` | query | `graph-id` | the graph, or nothing |
| `graph.list` | query | none of `limit`, `offset` required | `{ graphs, total, limit, offset }` |
| `graph.node.add` | command | `node` | none |
| `graph.node.update` | command | `node` | none |
| `graph.node.delete` | command | `node-id` | none |
| `graph.node.list` | query | `graph-id`; optional `limit`, `offset` | array of nodes, or with `limit` or `offset` `{ nodes, total, limit, offset }` |
| `graph.edge.connect` | command | `edge` | none |
| `graph.edge.delete` | command | `edge-id` | none |
| `graph.edge.list` | query | `graph-id`; optional `limit`, `offset` | array of edges, or with `limit` or `offset` `{ edges, total, limit, offset }` |

`data-store --help` and the REPL's `help` print the whole list. Over HTTP, `/help/<operation>` returns
the entry for one.

### Documents

#### `document.add`

Stores one document. Input is `{ "document": { … } }`:

| Field | Type | Required | Notes |
|---|---|---|---|
| `documentId` | string | yes | `<namespace>:<local-id>`: one segment before the first colon, no whitespace in the namespace. By convention the namespace is the project name. It is the key replication agrees on. |
| `title` | string | yes | non-empty |
| `kind` | string | yes | one of `adr`, `standard`, `feature`, `checklist`, `summary`, `initiative`, `content`, `vision`, `review`, `memory`, `note` (`note` is the catch-all) |
| `path` | string | yes | project-relative path. It is data the store keeps, not a file it reads |
| `body` | string | yes | the text that is searched. `""` is valid, absent is not |
| `facets` | `{name, value}[]` | no | exact-match metadata. `name` is non-empty and has no `:`. `value` may be empty |
| `tags` | string[] | no | each non-empty |

Facets and tags are trimmed and lower-cased when stored, so `{"name":"Status","value":"Draft"}` is
kept as `status:draft` and found by `status` / `draft`.

```bash
data-store document.add --json '{
  "document": {
    "documentId": "demo:notes/hello",
    "title": "Hello",
    "kind": "note",
    "path": "notes/hello.md",
    "body": "quiescence is a state",
    "facets": [{"name": "status", "value": "draft"}],
    "tags": ["intro"]
  }
}'
```

`add` **refuses a duplicate id** (exit 3, code `duplicate-document`) instead of overwriting, because
the id is a real key. To replace a document, use `document.update`.

#### `document.get`

`--document-id demo:notes/hello` returns the stored document with its facets and tags normalised. An
unknown id is **not an error**: the envelope is a success with no `data`.

#### `document.remove`

Removes a document so its id can be added again. Removing an id that is absent is a no-op and
succeeds, so a re-ingest does not need to know what it has seen before.

#### `document.update`

Replaces a stored document's content, **the whole document**: title, kind, path, body, facets and tags, so send every field,
not only the one that changed. It is one transaction, so a failure (or a killed process) leaves the old content and never a
missing or half-written document. The result is `{ "changed": true, "revision": "2-…" }`.

- An id nothing holds is refused (`document-not-found`, exit 3), not added. Use `document.add`.
- Identical content writes nothing and answers `{ "changed": false, "revision": <the one it already has> }`.
- A `revision` in the input is refused by name: the store calculates it from the content.

#### `document.list`

Pages through documents **without their bodies**, in id order. Every input is optional, and none at all lists the corpus
(unlike `document.search`, which refuses empty criteria).

| Input | Type | Meaning |
|---|---|---|
| `kind` | string | documents of that kind |
| `path-prefix` | string | documents whose path starts with this, e.g. `docs/planning/` |
| `limit` | whole number | page size. Default 100. Must be positive |
| `offset` | whole number | documents to skip. Default 0 |

Each entry carries `documentId`, `title`, `kind`, `path`, `facets` and, when the document has one, `revision`. As with search,
**check `total` against the number of entries**: it is everything that matched before `limit` and `offset`.

#### `document.search`

Input is `{ "criteria": { … } }`. Every field is optional, but at least one of `text`, `kind`, `tags`
and `facets` must be present, because empty criteria would return the whole corpus (`INVALID_INPUT`,
exit 2). Fields combine by intersection.

| Field | Type | Matches |
|---|---|---|
| `text` | string | full text over the document, through SQLite FTS5. Prefix search is `term*`. |
| `kind` | string | documents of that kind |
| `tags` | string[] | documents carrying **every** tag |
| `facets` | `{name, value}[]` | documents matching **every** facet exactly, name and value |
| `limit` | number | page size. Default 50. Must be positive |

```bash
data-store document.search --json '{
  "criteria": { "text": "quiescence", "facets": [{"name": "status", "value": "draft"}] }
}'
```

```json
{ "hits": [ { "documentId": "demo:notes/hello", "title": "Hello", "kind": "note",
              "path": "notes/hello.md", "rank": -0.000001 } ],
  "total": 1, "limit": 50 }
```

- **Check `total` against `hits.length`.** `total` is everything the criteria matched before `limit`
  applied. If it is larger than the number of hits, the answer is a page, not the whole result. A full
  page of correct hits looks exactly like a complete answer, and this field is the only thing that
  tells them apart.
- `rank` is the BM25 score and is present only when full text took part. Lower is better, so sort
  ascending. A search on kind, tags or facets alone has no `rank`.
- Text is searched literally: hyphens and other punctuation are part of the term, not syntax. The two
  Lucene operators people type out of habit, fuzzy or proximity `~` and boost `^`, are refused by name
  instead of being silently misread.
- Hits carry no body. Fetch the document with `document.get`.

### Documentation ingest

#### `documentation.ingest`

`--path docs` reads the Markdown under a path, **inside the project root**, into the document store **and projects it into the
graph store**, using each file's front matter ([ADR-016](../../docs/architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md)). It is a write, so
the MCP read-only tier does not offer it.

- A new document is **added**, a changed one is **updated** in place, an identical one is **not written**: running the same ingest
  twice changes no revision.
- A **file** replaces that document and sweeps nothing. A **folder** also **retires** each stored document under it whose file is
  gone, and touches nothing outside the folder. A file that exists but could not be read, and anything under an excluded
  directory, is not retired.
- Document ids are `<project>:<local id>`, the project being the marker's name.
- **The graph** `<project>:documentation` (named `Documentation`) gets **a node per document**: the document's id, its title, its facets
  and the revision it was drawn from. A **reference** in the front matter (`extends`, `amends`, `supersedes`, `depends-on` and the rest of
  ADR-016's closed list) and a **relative Markdown link** each give **an edge**, labelled with the key or `links-to`, with the id
  `<source>|<label>|<target>`. One that matches no document or several draws no edge and is in the report. A run rebuilds each
  ingested document's *outgoing* edges and writes only what differs, so a second run writes nothing to either store; retiring a
  document removes its node and every edge touching it.
- `node_modules`, `.git` and symbolic links are not entered, and the report names them. Nothing outside the project is read, and
  no file is ever written.

The result is a report: `filesRead`, `added`, `updated`, `unchanged` (and the same three `byKind`), `retired`, `graph` (its id), `nodes`
(`added`, `updated`, `unchanged`, `removed`), `edges` (`added`, `removed`, `unchanged`), `notIngested` (read
but not stored, with the reason), `unreadable`, `excluded`, and `problems`: `malformedFrontMatter`, `unknownKinds`,
`invalidFacetNames`, `references` (unresolved or ambiguous) and `links`, each with the file, the line and what was wrong.
**Problems are data: the run succeeded and exits 0.** It exits non-zero only when it could not run: a path that is not found, not
Markdown, or outside the project is refused (exit 3), and an unreadable project root fails (exit 1).

```bash
data-store documentation.ingest --path docs
```

### Graphs

A graph has an id and a name. Nodes belong to a graph by `graphId`. Edges are directed and join two
node ids.

#### `graph.create`

`{ "graph": { "graphId": "deps", "graphName": "Deps" } }`. Both fields are required and non-empty. A
second graph with the same id is refused (exit 3, code `duplicate-graph`).

#### `graph.get`

`--graph-id deps` returns `{ "graphId", "graphName" }`, or a success with no `data` when there is no
such graph.

#### `graph.list`

`--limit 20 --offset 0`, both optional, returns `{ "graphs": [{ "graphId", "graphName" }, …], "total", "limit", "offset" }` in id
order. `total` is every graph the store holds; the default limit is 100.

#### `graph.node.add`, `graph.node.update` and `graph.node.delete`

```bash
data-store graph.node.add --json '{"node":{"nodeId":"a","graphId":"deps","label":"A"}}'
data-store graph.node.add --json '{"node":{"nodeId":"b","graphId":"deps","label":"B","facets":[{"name":"status","value":"accepted"}],"revision":"1-abc"}}'
data-store graph.node.update --json '{"node":{"nodeId":"b","graphId":"deps","label":"B, renamed","revision":"2-def"}}'
data-store graph.node.delete --node-id a
```

`nodeId`, `graphId` and `label` are required. `facets` (each a `name` and a `value`, normalised to lower case, a name has no `:`) and
`revision` are optional, and a node stored without them reads without them. The graph attaches no meaning to either: a projection puts a
document's facets and the revision it was drawn from there.

`graph.node.update` replaces the node's label, facets and revision **in one transaction** and leaves every edge touching the node alone
(an interruption leaves the old node, never a half-written one). A facet or revision the update leaves out is dropped. A node that is
not stored is refused (exit 3, code `node-not-found`).

`graph.node.delete` removes the node **and every edge that touches it**, outgoing and incoming, in one transaction. It used to leave
the edges behind. A node that is not stored is not an error.

#### `graph.node.list`

`--graph-id deps` returns `[{ "nodeId", "graphId", "label", "facets"?, "revision"? }, …]`: every node of the graph.

Give `--limit` or `--offset` (or both) and it returns one page instead: `{ "nodes": [...], "total", "limit", "offset" }`, the nodes in
node-id order, with `total` every node the graph holds. The default `limit` is 100 and the default `offset` 0, as for `graph.list`. A
`limit` that is not a positive whole number, or an `offset` below zero, is refused (exit 2). **A call with neither returns the whole
array, exactly as before**, so an existing caller is unaffected; the answer's shape follows whether you asked for a page.
**Check `total` against the number of nodes.** A page bounds what crosses to the caller; the store still reads the whole graph to
answer it. A graph that does not exist is an empty page with a `total` of 0.

#### `graph.edge.connect`, `graph.edge.delete` and `graph.edge.list`

```bash
data-store graph.edge.connect --json '{"edge":{"edgeId":"e1","sourceNodeId":"a","targetNodeId":"b","label":"extends"}}'
data-store graph.edge.delete --edge-id e1
data-store graph.edge.list --graph-id deps
```

`label` is optional: what the relation is. An edge from a node to itself is refused (exit 1, code `graph-store-error`).
`graph.edge.delete` removes that edge and no other, and refuses an id nothing holds (exit 3, code `edge-not-found`).
`graph.edge.list` returns `[{ "edgeId", "sourceNodeId", "targetNodeId", "label"? }, …]` for the graph. Like `graph.node.list`, it takes
`--limit` and `--offset` and then returns `{ "edges": [...], "total", "limit", "offset" }`, the edges in edge-id order. An edge is paged
by its own id, not by its endpoints: a page can hold an edge whose node is on another page.

## Results, errors and exit codes

The CLI, REPL and sidecar print one envelope per operation:

```json
{ "schemaVersion": "1.0.0", "correlationId": "<uuid>", "operation": "document.get",
  "kind": "query", "status": "success", "exitCode": 0, "data": { … } }
```

On failure, `status` is `"error"` and `error` carries `{ code, message }` in place of `data`. Branch
on `error.code`, not on the message.

| Exit code | Meaning | Example `error.code` |
|---|---|---|
| 0 | success (including "not found" on a get) | |
| 1 | failure: there is no project, or a store's own rule refused the request | `no-workspace`, `document-store-error`, `graph-store-error` |
| 2 | usage: unknown operation, input of the wrong shape, unknown mode | `UNKNOWN_OPERATION`, `INVALID_INPUT` |
| 3 | refused: a duplicate id, or an id nothing holds | `duplicate-document`, `duplicate-graph`, `document-not-found`, `node-not-found`, `edge-not-found` |

Two layers check input. The operation's own validation catches the **shape** (a missing or mistyped
field) and answers `INVALID_INPUT`, exit 2. The store's rules then check the **content**, and answer
with the store's own code at exit 1: a `documentId` with no namespace, a `kind` outside the list, a
self-edge, or `~` or `^` in search text.

The CLI process exits with the same code. Over HTTP the equivalent is the status code (400 for invalid
input, 404 for an unknown operation, 405 for a command sent with `GET`).

## Where the data lives

```text
<project root>/
└── .data/                      (or the directory named by DATA_STORE_MARKER_DIR)
    ├── project.json
    ├── document-store/document-store.db
    └── graph-store/graph-store.db
```

Two separate SQLite files, one per store, both created the first time any command other than `init` or
`status` runs in the project (even `--help` or a query). Nothing is written beside the
binary's own source, and a run in a project never touches another project's files. To back up or move
the data, copy the marker directory while no `data-store` process is running.

The stores are ordinary TypeDBLite databases, so the engine's change log and replication apply to
them: see [Replication and search](../../docs/guides/replication-and-search.md).

## Configuration

| Setting | Effect | Default |
|---|---|---|
| `DATA_STORE_MARKER_DIR` | the marker directory to look for and keep the stores beneath (one plain name) | `.data` |
| `DATA_STORE_ROOT` | use this directory as the project root instead of searching upward | search from the working directory |
| `--root <directory>` | after `--sidecar`, `--mcp` or `--repl`: the same as `DATA_STORE_ROOT` for that process | not set |
| `DATA_STORE_PORT` | the HTTP transport's port (`0` picks a free one) | `3400` |
| `DATA_STORE_ENGINE` | `typedblite` keeps the stores in files beneath the project; `typedb` keeps them on a TypeDB server ([below](#on-a-typedb-server)) | `typedblite` |
| `--engine <name>` | after `--sidecar`, `--mcp` or `--repl`: the same as `DATA_STORE_ENGINE` for that process | not set |
| `TYPEDB_URL`, `TYPEDB_DATABASE`, `TYPEDB_USERNAME`, `TYPEDB_PASSWORD` | the server, the database both stores use, and who to sign in as; all four are needed with `typedb` | not set |

There is no configuration file.

### On a TypeDB server

With `DATA_STORE_ENGINE=typedb` both stores live in one database on a TypeDB 3.x server instead of in the marker
directory ([ADR-019](../../docs/architecture/adr-019-a-typedb-server-is-an-engine-adapter-reached-over-http.md)). The
project and its marker are still needed: they name the project and its namespace. The database is created when it
is missing. The password never appears in a message.

```bash
DATA_STORE_ENGINE=typedb TYPEDB_URL=http://localhost:8000 TYPEDB_DATABASE=docs \
TYPEDB_USERNAME=admin TYPEDB_PASSWORD=… data-store document.list
```

What changes on a server:

- **Full-text search and compaction are refused by name** (`document.search` and `document.compact`, code
  `operation-unavailable`, exit code 3): they work on TypeDBLite's change log, and a server keeps none. Adding,
  reading, listing, updating and removing documents, the graphs and the documentation ingest work as usual.
- 🔴 **One writer per database.** One `data-store` process runs its writes one at a time, so a duplicate id is refused
  as it is locally. Two processes writing to the same database can race, and TypeDB then lets both copies of an id
  commit. Run one `data-store` that writes to a database at a time.
- **TypeDB is the stricter engine**: a write TypeDBLite accepts can be refused at commit, and every call is a
  network round trip.
- The rest of what differs on a server, and how to use the adapter from an application, is in
  [On a TypeDB server](../../docs/guides/embedding-the-runtime.md#on-a-typedb-server).

To try it from a checkout, `npm run dev:typedb` starts a TypeDB server in Docker and serves this app's HTTP API on it,
restarting it as the stores or the adapter change ([the adapter's README](../../libs/typedb-server/README.md#by-hand)).

## Architecture

```mermaid
flowchart TB
  subgraph transports["Transports: @devx-micro/app-*"]
    cli["CLI"]
    repl["REPL"]
    sidecar["JSON-NL sidecar"]
    http["HTTP controller"]
    mcp["MCP server (stdio)"]
  end
  runtime["CqrsToolRuntime<br/>one dispatch path"]
  ops["operationsFor(root)<br/>document.* + graph.* descriptors"]
  cqrs["NestJS CQRS command and query buses"]
  docs["document-store<br/>application, then infrastructure"]
  graphs["graph-store<br/>application, then infrastructure"]
  nodehost["@typedblite/node-host"]
  dbs[(".data/document-store<br/>.data/graph-store")]

  cli & repl & sidecar & http & mcp --> runtime
  runtime --> ops
  runtime --> cqrs
  cqrs --> docs & graphs
  docs & graphs --> nodehost --> dbs
```

This app is the **only composition root** over the store contexts. Each context has a domain layer
(no framework), an application layer (commands, queries and handlers on the CQRS buses) and an
infrastructure layer (the TypeDBLite-backed repository and its runtime module). See
[ADR-015](../../docs/architecture/adr-015-the-document-and-graph-stores-live-in-this-repository.md).

| File | Role |
|---|---|
| [src/main.ts](src/main.ts) | the entry point: picks the transport from the first argument, runs it, closes the stores |
| [src/app/data-store-tool.ts](src/app/data-store-tool.ts) | finds the project root, builds the operation list, creates the runtime and its `close` |
| [src/app/data-store-runtime.module.ts](src/app/data-store-runtime.module.ts) | composes the two stores' runtime modules, each with its own `storagePath` |
| [src/app/project-marker.ts](src/app/project-marker.ts) | the project marker, bound to `.data` or the directory you choose |
| [src/app/app.module.ts](src/app/app.module.ts) and [src/app/tool.controller.ts](src/app/tool.controller.ts) | the HTTP transport: one generic route, not one per operation |

Design points worth knowing before you change anything:

- **One dispatch path.** HTTP does not know how to dispatch. Its controller hands every request to the
  same `CqrsToolRuntime` as the other transports, so an operation cannot be reachable on one transport
  and missing on another, and a new operation is on HTTP the moment its descriptor exists.
- **Descriptors are concatenated, not wrapped.** `data-store document.search` and the document store's
  `document.search` are the same object, so their argument shapes cannot drift.
- **The stores do not know where the project is.** Each takes an explicit `storagePath`. The app finds
  the project and gives each store its directory beneath the marker.
- **A descriptor's `kind` selects the bus**, so it must match its handler's decorator. The stores' specs
  dispatch every operation to prove it.
- **`close` closes both stores.** They are separate SQLite files with separate locks, and a partial
  close leaves one held for the next run to trip over.
- **No NestJS outside the places that need it.** NestJS is allowed in this app and the stores'
  application and infrastructure layers, never in the runtime, session, node-host or a domain package.

## Using it from code

The package's entry point exports the pieces a host needs to embed the stores without a transport:

```ts
import { createDataStoreTool } from '@typedblite/data-store';

const tool = await createDataStoreTool({ cwd: '/path/to/project' }); // add markerDirectory: '.acme' if not .data
try {
  const envelope = await tool.runtime.dispatch('graph.get', { 'graph-id': 'deps' });
  console.log(envelope);
} finally {
  await tool.close(); // closes both stores
}
```

`createDataStoreTool` takes `{ cwd }` to skip discovery and `{ markerDirectory }` to choose the marker
directory (default `DATA_STORE_MARKER_DIR`, then `.data`), and returns `{ runtime, close }`.
`dataStoreOperations()` returns the raw descriptors and `operationsFor(root, marker)` the list a transport
should expose (guarded when there is no project). `DataStoreRuntimeModule.forWorkspace(options)` is the
Nest module for hosts that compose their own application.

`dispatch` returns the same envelope the CLI prints. Always call `close`, in a `finally`.

## Development

Run from the workspace root.

```bash
npm exec nx -- run data-store:build       # tsc -b, then marks out/main.js executable
npm exec nx -- run data-store:typecheck   # specs included
npm exec nx -- run data-store:test        # builds first, then runs vitest
```

| Tests | What they prove |
|---|---|
| `src/app/data-store-transports.spec.ts` | unit specs beside the source |
| `test/composition-root.test.mts` | the two stores compose, from inside the workspace |
| `test/transports.test.mts` | each transport answers the same operations through the real buses |
| `test/binary.test.mts` | the **built** binary, spawned from a project outside this repository: packaged assets, exit codes, the unmarked-directory message, state placed beneath the marker |

`binary.test.mts` spawns `out/main.js` and never imports it, on purpose: some failures (a wrong `main`
field, Nest aborting bootstrap with logging off and exiting with no output) are invisible in-process.
Tests that need a project build a temporary directory with a `.data/project.json`; none write into the
repository.

The 80% coverage floor applies. The block in `main.ts` that only runs when the file is the process
entry point is excluded from it and covered by `binary.test.mts` instead.

**The editor's copy.** `nx run data-store:bundle` makes `dist/main.mjs` (one ESM file, `node:sqlite` external) with the two schema files
beside it, and the VS Code extension ships all three under `out/data-store/` and runs them as `--sidecar --root <project>` for
*Ingest Documentation*. `bundle.test.mts` runs that bundle as a sidecar from another directory and ingests a folder.

The package is published to npm in the bundle with the rest of TypeDBLite, at the same version. See
[Releasing](../../docs/development/releasing.md) and the repository's [AGENTS.md](../../AGENTS.md).

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `needs a project, and this directory is not one` | there is no `<marker directory>/project.json` in this directory or any parent. Run `data-store init` ([Setting up a project](#setting-up-a-project)), set `DATA_STORE_ROOT`, or check `DATA_STORE_MARKER_DIR` matches the project's marker |
| `Invalid marker directory "…"` | `DATA_STORE_MARKER_DIR` is not one plain directory name |
| an operation finds no data a run before found | the run used a different marker directory, so it opened different stores |
| `INVALID_ARGUMENTS: An operation is required` | the first argument was a flag. Put the operation first, or use a mode flag (`--repl`, `--sidecar`, `--mcp`) alone |
| `data-store init: '…' is not an existing directory`, exit 2 | the path is wrong. `init` marks a directory that exists and does not create it |
| `data-store status` exits 1 | the directory is not a project, or its marker is damaged: read `problem`. `data-store init` creates one |
| `unknown mode '--…'`, exit 2 | a misspelt mode flag. Only `--repl`, `--sidecar`, `--mcp`, `--cli` and `--help` are modes (`--mcp-write` is a tier of `--mcp`) |
| `Document id "…" is not namespaced`, exit 1 | a `documentId` needs a `<namespace>:` prefix, as in `demo:notes/hello` |
| `INVALID_INPUT … needs an object 'document'` | an object argument was passed as a flag. Pass it as `--json '{"document":{…}}'` |
| `INVALID_INPUT … needs at least one of: criteria.text, …` | `document.search` was given empty criteria. Give it something to match |
| `duplicate-document`, exit 3 | the id exists. `document.remove` it first to replace it |
| a search returns exactly 50 hits | compare `total` with `hits.length`. If `total` is larger, raise `limit` or narrow the criteria |
| a facet filter finds nothing | facets are stored lower-cased and matched exactly: check name and value, not just case |
| HTTP 405 | a command was sent with `GET`. `POST` it |
| an MCP call says `not available in the read tier` | the tool is a command. Start with `--mcp --mcp-write` if the agent should write |
