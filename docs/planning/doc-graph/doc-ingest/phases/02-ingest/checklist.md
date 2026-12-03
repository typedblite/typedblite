---
kind: checklist
status: in-progress
feature: doc-ingest
phase: 02-ingest
---

# Phase 02 — The ingest, documents only

**Branch:** `phase/doc-ingest/02-ingest`, from `feat/doc-ingest` · **Opened:** 2026-12-02 ·
**Feature:** [Documentation Ingest](../../doc-ingest.feature.md) ·
**Governed by:** [ADR-016](../../../../../architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md)
D1, D9 to D12 · **Builds on:** [Phase 01](../01-extraction/summary.md)

**Goal.** `documentation.ingest` works on documents alone, on all five transports: a folder or one file is read, extracted with
the Phase 01 library, and **added, updated in place or left alone** in the document store, with a **report**. Underneath it, the
document store gains the **revision** and `document.update`, and `document.list`. Nothing is written to the graph store in this
phase: the graph is Phase 03. The ingest's own **kill test** lives here.

This phase has two halves that depend on each other in one direction: the revision, `document.update` and `document.list` come
first (they are the document store's, and generic), and the ingest is built on them. If the first half turns out to be most
of the phase, it is the natural place to split; decide that at its exit evidence, not before.

## Process

- [x] Cut `phase/doc-ingest/02-ingest` from `feat/doc-ingest`
- [x] Write this checklist's decisions (below) into `summary.md` as they are taken, not at the end
      *Evidence:* All eight decisions are in summary.md, each written when it was taken: revision types, update of an absent id, list's shape, then the five above.
- [x] 🔴 **Every new command and query ships with a Cucumber/Screenplay feature** (`libs/acceptance`, [its README](../../../../../../libs/acceptance/README.md)):
      the document update, the document list and the ingest each get `features/<context>/<name>.feature` with a refusal scenario and an
      action in `features/support/<context>.ts`, and `npm run check-acceptance` passes. The guard fails by name for a command or query without both.
      *Evidence:* UpdateDocumentCommand (update-document.feature, 6 scenarios), ListDocumentsQuery (list-documents.feature, 8) and IngestDocumentationCommand (ingest-documentation.feature, 16); npm run check-acceptance reports all 15 commands and queries covered; acceptance is at 63 scenarios.

## Measurements first

Both were handed over from Phase 00 as **not measured**, and the design stands on them. Re-run on a scratch store, before any code.

- [x] 🔴 **A `document.update`-shaped write is one transaction:** replace a document's content inside one
      `TypeDBLiteDatabase.transaction`, throw before it commits, and the document is at its **old** content; commit, and it is at
      its new. Record the script and its output as evidence
      *Evidence:* [update-transaction.mjs](measurements/update-transaction.mjs): a throw leaves `Old`, a commit gives `New`, a SIGKILL between the delete and the insert leaves `Old` (1 document), and the same kill with no transaction leaves 0 documents. Tabled in the summary.
- [x] 🔴 **The document schema takes `doc-revision` on an existing store:** apply the schema with the new optional attribute and
      its `owns` to a store that already holds documents; it opens, **keeps every row**, reads the old documents as having no
      revision, and takes a revision on a new write
      *Evidence:* [revision-schema.mjs](measurements/revision-schema.mjs): it reopens, keeps 3 of 3 documents and their facets, reads none as having a revision, takes a revision on an old and a new document, and full-text search still finds all four. Tabled in the summary.

## The revision (document-store domain, ADR-016 D12)

Generic, and the store learns nothing about ADRs. Specs run in `document-store-domain`, with no store.

- [x] `document-store-domain` depends on **`@typedblite/content-revision`**, exact, and on nothing else new: no `@nestjs/*`, no
      I/O. The architecture spec for the library still passes, and `check-packages` does
      *Evidence:* *Evidence:* `architecture.spec.ts` (new: the checklist assumed one existed; the domain had none): imports only relative, `persistence-domain` and `content-revision`; manifest dependencies are exactly those two at the bundle version, pinned; no `@nestjs/*`. Planting `import 'node:fs'` in `src/lib/leak.ts` failed it by name. `npm run check-packages` and `npm ci --dry-run` pass.
- [x] **The state that is hashed** is `{ type: 'document', attributes: [doc-title, doc-kind, doc-path, doc-body, one doc-facet
      per facet, one doc-tag per tag], roles: [] }`: everything except the id and the revision. One function,
      `documentRevision(document, parentRevision?)`, in the domain, over `computeRevision`
      *Evidence:* *Evidence:* `revision.spec.ts` (14 specs): the exact state (title, kind, path, body, facet and tag attributes, no roles), no `doc-id` or `doc-revision`, normalised first, equal to the library's `computeRevision` over it, unchanged by id, a carried revision or reordering, changed by each of title, kind, path, body, a facet and a tag, and the canonical encoding keeps `x`+`y` apart from `xy`+empty.
- [x] **Format and generation:** a new document is `1-<digest>`; an update is the **parent's generation plus one**; a document with
      no revision (stored before this) is treated as having no parent, so its next write is `1-…`
      *Evidence:* *Evidence:* `revision.spec.ts` 'the format and the generation' (6 specs): `1-` + 32 hex for a new document, parent generation plus one, a different digest on a different parent, a chain 1-2-3, no revision means no parent, a malformed parent is refused.
- [x] **A caller cannot supply a revision.** `document.add` rejects an input carrying one, by name, and the
      stored revision is always the store's calculation (`document.update`'s refusal is an item in its own section)
      *Evidence:* assertDocumentIsWellFormed refuses a 'revision' key (code revision-supplied) and the document.add descriptor's validate refuses document.revision; two specs, and the descriptor guard turned its spec red when disabled. nx test of document-store domain, application and infrastructure pass.
- [x] **Where it is read:** `document.get` and each search hit carry `revision`. It is not a facet and not a search criterion
      *Evidence:* document.get and each search hit (structural and full-text) carry revision, as RevisedDocument / DocumentSearchHit.revision; add writes doc-revision from documentRevision. libs/document-store/infrastructure/test/revision.test.mts: equals documentRevision, on hits, not a facet and not findable as one, an old-schema document reads as having none and not as absent. Disabling the read turned the suite red.
- [x] 🔴 *Checked to fail:* hashing the **id** into the state, leaving a **tag** out, and sorting nothing (so facet order matters)
      each turn a named spec red. And these hold: changing the id alone or the revision alone changes nothing; facet and tag order
      change nothing; **the same content on the same parent gives the same revision on two separate stores**
      *Evidence:* Hashing the id turned 3 domain specs red (does not change when only the id changes, holds neither the id nor the revision, the state shape); leaving tags out turned 3 red (changes when a tag changes/removed, the state shape); an order-sensitive hash turned 2 red (does not change when facets or tags are reordered, the library's own computeRevision). Same content on two separate stores gives the same revision (revision.test.mts). All restored; the three document-store suites pass.

## `document.update` and `document.list`

- [x] **The schema:** `doc-revision` as an optional attribute `document` owns, applied on open like every other schema change
      *Evidence:* doc-revision is an optional attribute document owns in document-store.schema.typeqlite (added with the read side); an old-schema store takes it (measurements/revision-schema.mjs) and the infrastructure tests read an unrevised document as having none.
- [x] **`document.update`** (command, handler, descriptor with `validate`, repository method): replaces a document's title, kind,
      path, body, facets and tags **in one transaction** and stores the next revision. Never partly
      *Evidence:* UpdateDocumentCommand, handler, descriptor with validate, and TypeDBLiteDocumentRepository.update: delete and insert inside one database.transaction. test/update-and-list.test.mts replaces every field and gives generation 2 then 3, writes nothing for identical content, refuses an absent id, and leaves the old content when the insert fails after the delete. Disabling the transaction turned that spec red. Acceptance feature update-document.feature (6 scenarios).
- [x] 🔴 *Checked to fail:* a repository whose update **removes then adds** in two steps, with a failure between them, leaves the
      document **missing**; the spec for the real one does not. Both are written, and the first is shown red
      *Evidence:* NaiveRepository in update-and-list.test.mts deletes then inserts as two statements: with the same broken insert it leaves the document missing (asserted), while the real update leaves the old content. Both written; the naive one fails exactly where the real one holds, and removing the real one's transaction turned its spec red.
- [x] **`document.update` refuses a supplied revision, by name**, as `document.add` does (the domain guard is shared; the descriptor
      `validate` needs its own, with a spec)
      *Evidence:* documentFrom is shared by document.add and document.update, so the descriptor refuses document.revision by name for both; specs for update in document-store-tool-operations.spec.ts and the infrastructure test, plus the acceptance scenario 'A caller cannot supply a revision'.
- [x] **`document.list`** (query, handler, descriptor): paged, **no body**, in a stable order, carrying id, title, kind, path,
      revision and facets. `document.search` still refuses empty criteria, unchanged
      *Evidence:* ListDocumentsQuery, handler, descriptor, repository.list: id order, limit and offset, kind and path-prefix filters, no body, carrying id, title, kind, path, revision and facets; document.search still refuses empty criteria (asserted in the infrastructure test). Acceptance feature list-documents.feature (8 scenarios).
- [x] A document stored **before** revisions: `document.get` and `list` read it as having **no** revision, an unchanged old
      document is left alone, and its next write gives it `1-…`. Proved on an old-schema store, as the first measurement
      *Evidence:* update-and-list.test.mts inserts a document with no doc-revision: get and list read it as having none (not absent), an unchanged update leaves it alone and answers no revision, and a changed one gives 1-… The old-schema store itself is the Phase 02 measurement (revision-schema.mjs).
- [x] Both operations are on **every transport**: in `--help`, the REPL, the sidecar, HTTP and the MCP tool list. The MCP
      **read-only tier lists `document.list` and not `document.update`**
      *Evidence:* Built binary, in a scratch project: --help lists document.update and document.list; the CLI ran add, update (changed, then unchanged), refused an absent id (exit 3) and a supplied revision (exit 2), and listed; the sidecar answered document.list; --mcp lists document.get, document.list, document.search and no update. The REPL, HTTP and write-tier MCP are the same descriptors, covered by the data-store suites (13 operations).
- [x] *Checked to fail:* adding `document.update` to the read-only tier, or leaving `document.list` out of it, fails the MCP spec
      *Evidence:* Marking document.update a query turned 4 data-store specs red, and marking document.list a command turned the same 4 red (mcp.spec.ts x2, binary.test.mts, transports.test.mts). Both restored.

## The `doc-ingest` application and infrastructure libraries

CLAUDE.md asks for the `nx-generate` skill when scaffolding. The sibling `libs/graph-store/{application,infrastructure}` is the
model for the layout either way.

- [x] `libs/doc-ingest/application` (`doc-ingest-application`, tags `scope:doc-ingest`, `type:application`) and
      `libs/doc-ingest/infrastructure` (`doc-ingest-infrastructure`, `type:infrastructure`): package files, tsconfigs, vitest
      config, LICENSE, README, `.gitignore` (so `out/` is not committed again), at the bundle's version
      *Evidence:* Both libraries exist with package.json, tsconfigs, vitest config, LICENSE, README and .gitignore at 0.3.4, scaffolded from the graph-store siblings (nx-generate was not used: no generator knows this repository's layout, as in Phase 01). Both build.
- [x] Registered in the four places a published library is (`nx.json`, `tools/publishable.mjs`, `tsconfig.base.json`, root
      `workspaces`) plus `package-lock.json`; `npm run check-packages` passes; listed in the README and AGENTS.md
      *Evidence:* nx.json release.projects, tools/publishable.mjs, tsconfig.base.json paths and (already, via libs/doc-ingest/*) workspaces, plus package-lock.json. npm ci --dry-run passes; npm run check-packages: every package ships what it should (17). Listed in README.md and AGENTS.md.
- [x] 🔴 **The layering is enforced by a spec, not described:** the application imports no `node:*`, no file system; only the
      infrastructure reads files; the domain gains **no** dependency; the dependencies run one way (infrastructure → application →
      domain, and the application → the document store's application messages). NestJS is allowed in the application and the
      infrastructure only (ADR-015 S3)
      *Checked to fail:* planting `import 'node:fs'` in the application fails the spec by name
      *Evidence:* src/architecture.spec.ts in the application (12 specs) and the infrastructure (10): an import allow-list per layer, exact dependency sets at the bundle version, NestJS only as a peer, the application importing no node:* module, the domain's manifest unchanged (document-store-domain only), and no library importing the infrastructure. Planting import 'node:fs' in the application failed 2 specs by name (imports no Node module; imports nothing but relative modules and its declared packages); removed.

## Reading the corpus (infrastructure)

- [x] **`.md` files under the path, depth-first in a stable order.** `node_modules` and `.git` are excluded and **named in the
      report**. A file's path is stored **relative to the project root** with forward slashes, on Windows too
      *Evidence:* FileSystemCorpusReader.read over a scratch tree: .md files in code-unit order of their relative paths (docs/a.md, docs/a/inner.md, docs/b.md, docs/z/deep.md), a second read identical, node_modules and .git skipped and named in excluded, paths project-relative with forward slashes (split on path.sep, so Windows gives the same; Windows CI is the check).
- [x] 🔴 **Nothing outside the path is read, and no file is ever written.** A path outside the project root is refused (`..`, an
      absolute path elsewhere, a symlink whose target is outside); **symbolic links are not followed**. A spec runs the ingest on a
      scratch tree and asserts the tree is byte-for-byte what it was
      *Evidence:* Refused: .., ../outside, docs/../../outside, ../does-not-exist, an absolute path elsewhere (existing or not), a symlink as the path, and a symlinked ancestor; symlinks met in the walk are not followed and are named. A scratch tree is asserted byte for byte unchanged (paths, sizes, sha256, links) across reads and refusals; a source scan finds no write API and the import list is lstat/readFile/readdir/realpath. Planting a writeFile failed 3 specs; disabling the lexical check failed 2; treating links as directories failed 1.
- [x] **A missing path is refused** with "not found" (Q2), an unreadable root is an "ingest could not run" error, and a single
      file that is not `.md` is refused by name
      *Evidence:* path-not-found ('was not found', exit 3), a non-.md file refused by name (not-markdown, exit 3), a missing project root and an unlistable folder are ingest-could-not-run (exit 1); an unreadable file is listed in unreadable and the rest is read (the two chmod specs skip when run as root or on Windows).
- [x] The project root and the namespace come **from the marker**, as every other operation finds them
      *Evidence:* DocIngestRuntimeModule.forProject({ root, namespace }) is fed by resolveProject in data-store: the root as every operation finds it, the namespace the marker's project name (the marker package's synthetic 'override' for an unmarked override). composition-root.test.mts: a project marked 'zeta' ingests docs/a.md as zeta:a, and a path outside the root is refused at exit 3.

## `documentation.ingest` (application)

- [x] **The descriptor**, `documentation.ingest` with one `path` (Q1), `validate`d, one operation on every transport. It is a
      **write**, so the MCP read-only tier does not list it
      *Evidence:* createDocIngestToolOperations: kind command, validate refuses a missing, blank or non-string path (INVALID_INPUT, exit 2, not echoed), the schema agrees with validate. data-store lists it on every transport (14 operations); mcp.spec asserts it is in the write tier and not the read tier, and marking it a query turned 5 specs red.
- [x] **A new document is added; a changed one is updated in place; an identical one is not written at all.** Identical means
      title, kind, path, body, and the **sets** of facets and tags (ADR-016 D12). A second run of the same ingest therefore changes
      **no revision** and the report says `unchanged`
      *Evidence:* IngestDocumentationHandler decides identical by the document store's own revision digest over title, kind, path, body and the sets of facets and tags, and dispatches nothing for it. Spec: a second run issues zero write commands, reports unchanged, and leaves the revision; a changed file is one UpdateDocumentCommand (generation 2) and its neighbour keeps its revision; a facet change counts as a change. Real binary on a copy of docs/: 126 added, then 0 added 0 updated 126 unchanged.
- [x] **A single file** replaces that document and sweeps nothing. **A folder** also **retires** each stored document whose `path`
      is under the folder and which is no longer on disk (`document.remove`), and **touches nothing outside the folder**
      *Evidence:* A file ingest retires nothing, except a stored document at the same path under a different id (a changed kind): two specs. A folder retires stored documents under it that the run did not produce, and nothing outside it, including the look-alike docs/ab next to docs/a. A file that was unreadable and anything under an excluded directory is not retired.
- [x] **The known set** for resolving references and links is the documents **stored** (`document.list`) joined with those in
      this run, so a single-file ingest can resolve to documents ingested earlier. A reference or link that matches **none or
      several** is in the report and draws no edge (there are no edges yet)
      *Evidence:* Known set = every stored document (document.list, paged) joined with the run's, less those just retired. Spec: a single-file ingest resolves a link to a document ingested earlier, and the same file in an empty store reports it unresolved (line 2); a reference naming two documents is ambiguous and one naming none is unresolved; none draws an edge (there are none yet). Acceptance scenarios cover the same.
- [x] **The report** (D10): documents **added, updated, unchanged**, by kind, **retired**, files **read and not ingested** and why,
      the exclusions, **malformed front matter** by file, **unresolved and ambiguous references and links** (file, line, key or link,
      the token), unknown kinds. **The exit code is 0 unless the ingest could not run**
      *Evidence:* IngestReport: scope, filesRead, added/updated/unchanged and the same by kind, retired, notIngested (with reason), unreadable, excluded (named), and problems grouped as malformedFrontMatter, unknownKinds, invalidFacetNames, references and links, each with file, line and detail. A file the store or identity refuses goes in notIngested and the run continues. Exit 0 unless the reader refuses or fails (CorpusError: 3 for not found, not markdown and outside the project; 1 for could not run).
- [x] *Checked to fail:* a run that **writes an unchanged document**, one that **retires a document outside the folder**, and one that
      **exits non-zero for a problem** each turn a named spec red
      *Evidence:* Disabling the identical check turned 4 specs red (the second-run spec among them); removing the in-scope check from the retire filter turned 'a folder touches nothing outside the folder' red; throwing when a problem was found turned 3 red ('problems are data' and the two known-set specs). All restored.

## Proving it end to end

Against a project **outside this repository**, through the real buses (the data-store's own binary test shape).

- [x] **All five transports** run `documentation.ingest` on a folder and on a file: CLI, REPL, sidecar, HTTP and MCP
      *Evidence:* test/ingest-end-to-end.test.mts: each of the CLI (spawned), REPL, sidecar, HTTP and MCP (spawned, --mcp --mcp-write) ingests a 9-document folder in a project in the OS temp directory (9 added, scope folder), then one file of it (1 unchanged, scope file).
- [x] **Twice leaves the counts and every revision as the first run did**, and the second run writes nothing (a repository spy
      counts zero writes)
      *Evidence:* 30 documents: run 1 added 30; run 2 added 0, updated 0, unchanged 30, retired none, and spies on TypeDBLiteDocumentRepository.prototype add, update and remove were never called; a before/after snapshot of every document including its revision is equal.
- [x] **Edit one byte of a body** and only that document moves to the next generation; **delete a file** and a folder run retires
      it while a file run does not
      *Evidence:* Editing one document: 1 updated, 29 unchanged, only that document is at 2-… and every other document equals its earlier self. Deleting two files: a file run of a third retires nothing (12 stay), a run of the folder holding one retires exactly it, and the whole-docs run retires the other.
- [x] 🔴 **The kill test.** A child process running the ingest over a corpus of many documents is **killed at staggered points**,
      repeatedly. After each, **every document is at its old content or its new one, none is missing, none is half written**, and
      the **next run finishes the job** with a report equal to a clean run's
      *Checked to fail:* the non-transactional update from above, under the same test, loses a document
      *Evidence:* ingest-child.mjs runs the ingest in a child over 60 stored documents with 30 edited, 6 deleted and 10 new files, and the parent SIGKILLs it at 8 staggered points (10% to 80% of the faster of two clean runs, with a 25ms pause after each delete to widen the window). After each kill every document is its old or new content, none that should survive is missing and none is half written; the next run's final revisions equal a clean run's for every document, its report equals the clean run's apart from the counts that depend on how far the killed run got (which sum to the same total), and a further run writes nothing. At least 7 of the 8 were real kills; 6 consecutive runs of the data-store suite passed (one earlier run flaked on that guard, not on the invariants, which is why the kill points are now taken from the faster clean run). Checked to fail: replacing update with delete then insert outside a transaction lost a document at the same kill points (asserted), and making the shipped repository non-transactional turned the real kill test red ('e2e:group-0/doc-12 is missing, though it exists before and after').
- [x] **A store from before this phase** (old document schema, documents without a revision) is ingested: nothing is lost, the
      old documents get `1-…` only where their content changed
      *Evidence:* The schema with doc-revision stripped is opened through openSchemaDatabase and six documents are written with no revision, as extractDocument would store them: the data-store reads all six with none, one file changes, and the ingest reports 1 updated, 5 unchanged, 0 retired; all six remain, the changed one is at 1-…, and the five others are equal to what they were.
- [x] The extension is **untouched** and the **graph store is untouched**: no graph operation, schema or file changes in this phase
      *Evidence:* git diff feat/doc-ingest --name-only shows no path under libs/graph-store or apps/vscode, and no file whose name mentions graph or the editor except the planning checklist and summary. apps/data-store changed only to compose the ingest and count 14 operations.

## Decisions this phase takes (record each in the summary)

ADR-016 sets the bounds; these are inside them.

- [x] **A link to a file that exists but is not in the corpus** (49 of the 54 resolution problems over this repository's `docs/`,
      from the Phase 01 summary), against a link to a file that is **gone**. The report either separates them or does not. The
      infrastructure can tell them apart (it can look); the application cannot
      *Evidence:* Recorded in summary.md with the measurement: 51 of 51 link problems name a file that exists, 0 a file that is gone; not separated, handed to Phase 04.
- [x] **The five prose `applies-to` values** (the lifecycle standard's `applies-to: any effort spanning…`): the front matter is
      changed, or `applies-to` is read differently, or the report simply shows them
      *Evidence:* Recorded in summary.md: there are two prose values, not five; the report shows them as unresolved references, front matter and ADR unchanged.
- [x] **`document.list`'s shape:** the paging (limit and cursor, or offset), the order, and which filters it takes. Retiring a
      folder needs "documents under this path", so a path-prefix filter is asked for here
      *Evidence:* Recorded in summary.md: limit and offset, id order, kind and path-prefix filters, { documents, total, limit, offset }.
- [x] **`document.update` of an id that is not stored:** refused, or treated as an add. And what it returns (the new revision)
      *Evidence:* Recorded in summary.md: refused with document-not-found (exit 3), returns { changed, revision }.
- [x] **How `revision` appears in the types:** a field on `StoredDocument` that is optional on read and refused on input, or a
      separate type for what the store returns
      *Evidence:* Recorded in summary.md: RevisedDocument as the read type, StoredDocument unchanged, runtime refusal by name in the domain and the descriptor.
- [x] **A symbolic link inside the corpus:** skipped silently, or **read and not ingested**, with its reason in the report
      *Evidence:* Recorded in summary.md: not followed, named in excluded as 'symbolic link'; the reader spec covers it.
- [x] **The report's shape,** since Phase 04 shows it and Phase 03 extends it with nodes and edges. And what it says about
      nodes and edges **before** Phase 03 (omitted, or zero)
      *Evidence:* Recorded in summary.md: flat report; nodes and edges absent (not zero) until Phase 03; a spec pins the key list.
- [x] **A folder run retires a document that an agent added by hand** with a path under the folder and no file on disk. ADR-016
      says it is retired; the spec says so too, and the report names it, so it is never a surprise
      *Evidence:* Recorded in summary.md: retired and named; handler specs (retired, and left alone for a file or another folder) and two acceptance scenarios.

## Exit gate

The standard's gate, with new libraries, a new dependency edge and a schema change, so **from a clean tree**:

- [x] Delete every `out/` and `*.tsbuildinfo`, then `npm run gate` is green: build, typecheck, tests with the coverage floor,
      WASM, browser, e2e. `npm run check-packages` passes with the new libraries
      *Evidence:* Local 14 of 14 from a clean tree; CI run 47065296700 green on every job after the test-only fix (a282275). See summary.md, Exit evidence.
- [x] Every library touched or created meets the floor (80% of lines, statements and functions, enforced in CI), with no file
      excluded beyond the shared config's `index.ts` and spec exclusions
      *Evidence:* Lines/functions per library 87.5% to 100%; vitest.shared.ts unchanged. See summary.md.
- [x] 🔴 The conformance run is unchanged at **1742 of 1756**
      *Evidence:* baseline.json sums to 1742; conformance target passes; no change under libs/conformance, runtime, language, session or node-host.
- [x] CI dispatched on the phase branch passes on every required leg, Windows included
      *Evidence:* Run 47065296700: every job success, Windows included; PR title run 47065301229 success.
- [x] `summary.md`: the goal, the scope, what was built, the exit evidence, the decisions above, the two Phase 00 measurements, the
      handoff to Phase 03
      *Evidence:* Written: goal, scope, built, exit evidence, 8 decisions, 2 measurements, handoff.
- [x] The feature document's Phase Plan row becomes `Complete` and links the summary; Deferred is updated
      *Evidence:* Row is Complete (pending merge) and links the summary; Deferred gained the link-noise item.
- [x] Merged into `feat/doc-ingest`, and the phase branch deleted
      *Evidence:* PR #175 merged 2026-12-03; phase branch deleted locally and on origin.

## Out of scope

- The graph: nodes, edges, `graph.node.update`, `graph.edge.delete`, the cascade, `graph.list`, the projection. **Phase 03**
- The extension, the palette command and the Explorer menu. **Phase 04**
- Packaging the data-store in the `.vsix`. **Phase 05**
