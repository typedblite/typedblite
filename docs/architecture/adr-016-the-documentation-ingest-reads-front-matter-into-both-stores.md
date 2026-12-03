---
kind: adr
status: accepted
date: 2026-12-02
decision-owners: [Founder, TypeDBLite maintainers]
extends: [adr-015]
---

# ADR-016: The documentation ingest reads front matter into both stores and projects the graph

- **Status:** Accepted on 2026-12-02. The founder accepted D1 to D12 as written, and answered the feature's five open questions the same
  day (recorded in the feature document's *Decisions taken in Phase 00*).
- **Date:** 2026-12-02
- **Decision owners:** Founder; TypeDBLite maintainers
- **Extends:** [ADR-015](adr-015-the-document-and-graph-stores-live-in-this-repository.md) (the stores live in this
  repository; this adds a context over both, and changes the graph store's public surface).
- **Feature:** [doc-ingest](../planning/doc-graph/doc-ingest/doc-ingest.feature.md), in the
  [doc-graph initiative](../planning/doc-graph/doc-graph.initiative.md), whose decisions D1 and D2 this records.

---

## Context

The `data-store` binary has a document store and a graph store and nothing that fills them from a project's
documentation. The founder's model (2026-12-02): the document store keeps each `.md` file's content, full-text
searched; the graph store is a **projection of the documents' links and references**; and **both are indexed by the
metadata in the front matter**.

Four facts about the code as it stands (checked on disk 2026-12-02) shape the decisions:

1. **The document store is generic on purpose.** A document has an id, a title, one of eleven kinds, a path, a body,
   facets (`name:value`) and tags, and **no revision**. It cannot tell `status:accepted` from `flavour:vanilla`, and that is a property to
   keep. There is no required metadata.
2. **The graph store is too thin to be indexed by front matter.** A node has an id, a graph and a label. An edge has an
   id and two nodes, and no label. So the graph can neither carry a document's metadata nor say what a link means.
3. **A graph cannot be maintained from outside.** There is no `graph.edge.delete`, and `graph.node.delete` removes the
   node and **leaves its edges behind** (checked: an edge still lists after its source node is deleted). A projection
   that is rebuilt on every ingest needs both.
4. **Nothing lists.** `document.search` refuses empty criteria and there is no `graph.list`.

This repository's own documents already carry front matter (92 of 118 Markdown files under `docs/`): `kind`,
`status`, `date`, and references such as `extends: [adr-008]`, `depends-on: [editor, engine-host]` and
`feature: sync-demo`. A production application that ingests its own documentation reads a different header (a
`- **Status:** …` list under the H1) and writes facets only; its extraction rules (path is data, ids are namespaced,
exactly one facet per reference, a closed status vocabulary that fails a sweep by name) are carried over where they
still apply.

## Decisions

**D1. The ingest is the `documentation.ingest` command, in a new context `doc-ingest` over both stores.**
It takes a path to a folder or to one `.md` file and a project root (found through the marker, as every other
operation does). The context is three libraries in this repository's layout, `libs/doc-ingest/{domain,application,infrastructure}`:
the domain is the extraction, with no framework and no file system; the application is the command and its handler,
which dispatch to both stores' command and query buses; the infrastructure reads the file system. `apps/data-store`
composes it, so the CLI, REPL, sidecar, HTTP and MCP transports all get the operation from one descriptor. The three
libraries are published in the bundle, as ADR-015 S2 does for the stores.
*Rejected:* putting it in a client (the extension), which would leave the CLI and an agent without it; and putting
it in the document store, which would teach the store what an ADR is.

**D2. The extraction is pure and lives in `doc-ingest-domain`.** A function from a path and the file's text to a
document, its facets, its references and its links, with no I/O. This is where "what an ADR, a status or a feature
is" lives, and **the document store stays generic**. It is proven by a sweep test over this repository's own `docs/`.

**D3. Front matter is the metadata source.** The leading block between two `---` lines is read as a **small YAML
subset**: `key: value`, `key: [a, b]` (including `[]`) and `key:` followed by `- item` lines. A quoted scalar has its
quotes removed. Anything else (a nested map, an anchor, a multi-line string) is **malformed**: the block yields no
facets, the problem is named in the report with the file, and the document is still stored with its body, path and
path-derived kind. No YAML dependency is added, because the subset is what the corpus uses and a full parser would
admit shapes the facet model cannot hold. A file with **no** front matter falls back to the header block under the H1
(`- **Label:** value` lines, up to the first `##` or rule, with wrapped values joined), as the downstream does. A
`status:` further down a file is prose, never a claim.

**D4. Facets come from keys.** A key becomes the facet name, lower-cased, and a name has no `:`. A scalar gives one
facet and a list gives **one facet per item**, never a list in one facet (exact match is the only way a facet is
read). Values go through the store's own normaliser. The title is the front matter's `title`, else the H1, else the
file name. The `status` values this corpus uses are checked against a vocabulary the **sweep test** owns: a value
outside it fails the sweep by name, and the ingest itself stores whatever it finds rather than repairing it.

**D5. Kind: front matter first, then the path.** A front-matter `kind` that is one of the store's eleven wins. A
value that is not one is reported and the path rule is used. The path rule: a file under `docs/memories/` or
`docs/memory/` is `memory`; under `docs/standards/` is `standard`; under `docs/content/` is `content`; named
`adr-NNN-…` is `adr`; `VISION.md` is `vision`; `*.initiative.md` is `initiative`; `*.feature.md` is `feature`;
`checklist.md` is `checklist`; `summary.md` is `summary`; anything else is `note`. Every directory check runs before
the filename checks, so a memory about an ADR is never read as one.

**D6. Ids and paths.** The document id is `<namespace>:<local-id>`, the namespace being the `project` the marker
names. An ADR's local id is its file name without `.md` (`adr-015-the-document-and-graph-stores-…`); every other
document's is its project-relative path without a leading `docs/` and without `.md`. The stored `path` is
project-relative with forward slashes on every platform. The path is data the store keeps; the ingest reads the file
once and the store never does. A document also has a `revision`, beside its id ([D12](#d12)).

**D7. The graph is a projection, in one graph per project.** The graph's id is `<namespace>:documentation` and its
name is `Documentation`. Each document gives **one node**: its id is the `documentId` (so the two stores join on it),
its label is the title, and it carries **the document's facets, the same list** and the **revision** of the document it
was projected from ([D12](#d12)). Each reference or link gives **one edge**, labelled and keyed deterministically.

- **A reference** is a front-matter value under a key in a closed list kept in the domain: `extends`, `amends`,
  `supersedes`, `superseded-by`, `implements`, `depends-on`, `decided-by`, `operationalises`, `operationalised-by`,
  `constrained-by`, `applies-to`, `feature` and `features`. The edge's label is the key. Adding a key is a deliberate
  edit to that list.
- **A link** is a relative Markdown link, `[text](../a/b.md#heading)`, to a `.md` file. Its edge's label is `links-to`.
  External links, anchors alone, and links inside fenced code are not edges. The fragment is dropped.
- **Resolution.** A reference token resolves to the one stored document whose local id equals the token, or starts
  with it followed by `-` (so `adr-008` finds `adr-008-the-typeqlite-editor-…`), or whose file name without its kind
  suffix equals it (so `editor` finds `editor.feature.md`). A link resolves by its path against the stored `path`
  values. Resolution consults the **document store**, not only the files in this run, so a single-file ingest can link
  to documents ingested earlier. **Zero or several matches is a problem, reported, and draws no edge.** A document
  linking to itself draws none (the store refuses a self-edge).
- **The edge id** is `<sourceNodeId>|<label>|<targetNodeId>`, so the same reference is the same edge on every run, and
  two different relations between the same pair are two edges.

The projection is **derived**. It holds nothing the documents do not say, and a graph rebuilt from the same documents is
the same graph.

**D8. The graph store gains what a projection needs, and nothing else.**

| Change | Why |
| ------ | --- |
| `node-facet`: an optional, repeated attribute on `graph-node`; `facets` on `graph.node.add` | The graph is indexed by the same metadata as the documents (decision D1 of the initiative) |
| `edge-label`: an optional attribute on `graph-edge`; `label` on `graph.edge.connect` | A `supersedes` is not a `links-to` |
| `node-revision`: an optional attribute on `graph-node`, the revision of the projected document | The graph says which version of a document it was drawn from, so a stale projection is visible ([D12](#d12)) |
| `graph.node.update`: replaces a node's label, facets and revision, edges untouched | A re-ingest must change a node without destroying the **incoming** edges other documents own |
| `graph.edge.delete` by edge id | A re-ingest rebuilds a document's **outgoing** edges |
| `graph.node.delete` **also removes every edge that touches the node** | Today it leaves dangling edges, which a documentation graph cannot tolerate: a removed document would stay on as a ghost edge |
| `doc-revision`: an optional attribute on `document`; `document.update`, which replaces a document's content in one transaction and gives it the next revision | A document has a `revision`, and a re-ingest changes a document without a window in which it is missing ([D12](#d12)) |
| `graph.list` (paged) and `document.list` (paged, no body) | The explorer must open any store (decision D2 of the initiative); `document.search` keeps refusing empty criteria |

Every addition is **optional on input and absent on old data**, so an existing store is read exactly as before. (A revision is
never an input: the store calculates it, D12.)
**Checked on 2026-12-02:** re-applying the graph schema with the two new attributes and their `owns` to a store that
already held nodes and an edge succeeded, kept the old rows, and let both be written on the old ones. So the schema
applies on open, as it does today, with no separate migration. `graph.node.delete` removing edges is a **behaviour
change** to an existing operation, which is recorded in the changelog; nothing in this repository relies on the
dangling edge.

**D9. Re-ingest replaces, and never duplicates.**

- **A single file** replaces that document, updates its node, and rebuilds its outgoing edges. It sweeps nothing.
- **A folder** does the same for every file under it, then **retires** each stored document whose `path` is under the
  folder and which is no longer on disk: the document, its node and every edge touching it are removed. A document
  elsewhere is never touched.
- **Order** within a run: documents first, then nodes, then edges, so a target exists before an edge names it and a
  reference inside the run resolves.
- A document that is already stored is **updated in place** with `document.update`, one transaction, and a new document is
  added. Content identical to what is stored is **not written at all** (D12). So an interruption leaves each document at
  its old content or its new one, never missing and never half written. This is **not assumed**: Phase 02 proves it by
  killing a run mid-way, as the downstream application proves its own.
- Running the same ingest twice leaves the stores, and **every revision**, as they were after the first run.

**D10. The report says what happened, and what did not.** It carries: the number of documents **added, updated and unchanged**, the number by kind, the number of
nodes and edges, the files **read and not ingested** and why, **malformed front matter** by file, **references and links
that did not resolve** (file, key or link, the token), kinds that were not recognised, the exclusions, and the
documents retired. A problem is data in the report and never a failure of the run: the exit code is 0 unless the
ingest itself could not run (an unreadable root, a path outside the project, the stores unavailable).

**D11. The corpus is Markdown under the path given, and nothing else.** `.md` files, depth-first in a stable order.
The exclusions are `node_modules` and `.git`, and the report names them. Symbolic links are not followed. **A path that
is not inside the project root is refused**, and the ingest never reads outside the folder it was given and never
writes a file. No review artifacts and no packaged pages (the initiative's decision D6).

<a id="d12"></a>
**D12. A document has a `revision` as well as an `id`, and `@typedblite/content-revision` calculates it.**

- **Format.** A `generation-digest` string, from `computeRevision`: the generation is 1 for a document's first revision and
  the parent's plus one after that, and the digest is derived from the content, so the same content on the same parent gives
  the same revision on every node.
- **What is hashed.** The document as an entity state, `{ type: 'document', attributes: [doc-title, doc-kind, doc-path,
  doc-body, one doc-facet for each facet, one doc-tag for each tag], roles: [] }`: **everything except the id**, which is
  its identity, **and the revision itself**. The library sorts the attributes, so the order of facets and tags never changes
  a revision.
- **Who calculates it.** The **document store's domain**, inside the write, and never a caller. A caller supplies no
  revision, so a stored revision always describes the stored content, and a document added by an agent over MCP gets one
  exactly as an ingested one does. `document.add` gives `1-…`. `document.update` gives `computeRevision` of the new state with
  the document's current revision as the parent.
- **Unchanged content writes nothing.** The digest includes the parent, so writing identical content again would still
  produce a new generation. The ingest therefore compares the new document with the stored one (title, kind, path, body, and
  the facet and tag sets) and, when they are equal, keeps the revision and counts the document as `unchanged`. A
  revision's generation then counts the times the content *changed* in that store.
- **Removal keeps no tombstone in the document store.** The engine's change log records the deletion. A document added again
  after a removal starts again at generation 1.
- **Where it is read.** `document.get`, `document.list` and each search hit carry `revision`. It is not a facet and not a
  search criterion.
- **Graph nodes carry the revision of the document they were projected from**, not a chain of their own, and edges carry none
  (an edge's key already says which relation it is). A node whose revision differs from its document's is stale, and a
  re-ingest corrects it.
- **Old stores.** A document stored before this carries no revision, and is read as having none. Its next write, by `update`
  or by an ingest that finds changed content, gives it a revision as if it had no parent (`1-…`); an unchanged old document
  is left as it is until its content changes. (The graph schema's equivalent was **checked** to apply on open and keep its
  rows; the document schema uses the same mechanism and Phase 02 proves it on a document store.)
- **Not the change log's revision.** The engine's change log gives every entity a `rev` as well, from the same library
  ([ADR-003](adr-003-typedblite-change-log-and-sync-as-a-port.md) D3), over the stored entity **including** `doc-id` and
  `doc-revision`. The two are different values for different purposes: the document's revision is the application's account
  of its content, the change log's `rev` is the engine's account of the stored thing, and neither is compared with the other.
- **Dependency.** `document-store-domain` depends on `@typedblite/content-revision`, a published, framework-free library the
  runtime already depends on, so no domain library gains NestJS or a new third party.

*Rejected:* a hash of the body alone (it loses the generation, and is a second revision scheme beside the library's);
a timestamp or random revision (identical edits on two nodes would not converge); calculating the revision in the ingest
(a document added any other way would have none); and keeping a tombstone revision for removed documents (a second
history to replicate for a case the change log already covers).

## What this does not decide

- **How the extension reaches the binary, the Command Palette and Explorer commands, the explorer's webview and graph
  library.** Those are the extension's, decided in the doc-graph initiative (D3) and the graph explorer.
- **Live refresh** of the graph when a file changes. Ingest is a command a person or an agent runs.
- **Sources other than Markdown**, and a way to ingest from a Git revision.

## Consequences

- The data-store gains `documentation.ingest`, `document.list`, `document.update`, `graph.list`, `graph.node.update` and
  `graph.edge.delete`, and `graph.node.delete` changes. `document.get`, `document.list` and search hits gain `revision`. Its README, the operation tables and the MCP tool list change
  with them.
- **The revision is a promise about content, not about time.** Two documents with the same revision have the same content, and a
  higher generation means more changes in *this* store, not a later edit anywhere: stores that applied the same edits in the
  same order agree, and stores that did not do not, which is the change log's model.
- A release versions and publishes **three more packages** (the doc-ingest context) than ADR-015 counted.
- The graph store's schema and the document store's are unchanged in meaning for anyone who does not use the new fields.
  Replication of a node's facets and an edge's label travels as ordinary attributes; **a peer that has not opened the
  store since the upgrade has not applied the new schema**, and what it does with a revision that names an attribute type
  it lacks is **not yet checked**: Phase 03 tests two nodes before this ships.
- The extraction's vocabularies (the kinds' path rules, the reference keys, the statuses the sweep accepts) are
  constants in one library with a sweep test over `docs/`, so a new kind of document is a deliberate edit and a failing
  test, not a silent miss.
- The ingest can be run against this repository's own `docs/`, which is the worked example, the end-to-end fixture and
  the documentation's demo.
