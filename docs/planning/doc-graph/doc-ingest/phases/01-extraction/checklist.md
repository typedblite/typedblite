---
kind: checklist
status: in-progress
feature: doc-ingest
phase: 01-extraction
---

# Phase 01 — Extraction

**Branch:** `phase/doc-ingest/01-extraction`, from `feat/doc-ingest` · **Opened:** 2026-12-02 ·
**Feature:** [Documentation Ingest](../../doc-ingest.feature.md) ·
**Governed by:** [ADR-016](../../../../../architecture/adr-016-the-documentation-ingest-reads-front-matter-into-both-stores.md)
D2 to D7

**Goal.** A new library, `libs/doc-ingest/domain`, that turns a file's path and text into a document, its facets, its references
and its links, with **no I/O, no framework and no store**, and a sweep over this repository's own `docs/` that fails by name.
Nothing is written to a store in this phase; the ingest command, the corpus reader and the report are Phase 02.

## Process

- [x] Cut `phase/doc-ingest/01-extraction` from `feat/doc-ingest`
- [x] Write this checklist's decisions (below) into the summary as they are taken, not at the end

## The library exists

CLAUDE.md asks for the `nx-generate` skill when scaffolding. The sibling `libs/document-store/domain` is the model for the layout
either way.

- [x] `libs/doc-ingest/domain`: `package.json` (`@typedblite/doc-ingest-domain`, at the bundle's version, `files`/`exports`/`main` as
      the sibling's), `project.json` (Nx project **`doc-ingest-domain`**, tags `scope:doc-ingest` and `type:domain`, the sibling's
      `build`, `typecheck` and `test` targets), the three tsconfigs, `vitest.config.ts`, `LICENSE` (MPL-2.0), `README.md`
- [x] Its only dependency is **`@typedblite/document-store-domain`**, exact, for `StoredDocument`, `DocumentFacet`,
      `DocumentKind`, `DOCUMENT_KINDS`, `namespacedId`, `assertNamespace` and `normaliseFacet`. The output is a `StoredDocument`
      ready for `document.add`, and the dependency runs one way: **the document store never imports the ingest**
- [x] 🔴 No `@nestjs/*` anywhere in its dependencies or imports, and no `node:fs`, `node:path` or any other I/O in `src/` (a spec
      or script asserts both, so it cannot drift)
      *Evidence:* planting `import { readFileSync } from 'node:fs'` in `src/lib/leak.ts` failed `purity.spec.ts` with `/lib/leak.ts: node:fs`; removed, 14 specs pass.
- [x] Registered in the four places a published library is: `nx.json` (`release.projects`), `tools/publishable.mjs` (after
      `document-store-domain`, before its dependants), `tsconfig.base.json` (`paths`), and the root `package.json`
      `workspaces` (`libs/doc-ingest/*`, which `npm install` then links)
- [x] `npm run check-packages` passes after a build: the tarball ships `out` and `src`, no specs, no tsconfig
      *Evidence:* `@typedblite/doc-ingest-domain@0.3.4: 8 files, 6.3 kB packed`, and "Every package ships what it should." (re-run at the exit gate, once the library has its code).
- [x] It is listed where the other store libraries are: the README's package table, AGENTS.md's layout diagram and project list

## Front matter

Pure functions, each with specs; ADR-016 D3. Every "checked to fail" item names the change that must make a spec red.

- [x] **Splitting.** Only the *leading* block between two `---` lines is front matter. A file with none, a `---` rule later in the
      body, a block that never closes, a leading BOM and **CRLF line endings** are all handled. This repository's checkouts are LF on every platform
      (`.gitattributes`), so the live sweep never sees CRLF; a project the ingest runs on may, so a **fixture** must
      *Evidence:* *Evidence:* 11 specs in `front-matter.spec.ts`: leading block only, none, blank line first, a rule in the body, `...` close, empty block, unclosed block named, BOM, CRLF and lone CR; the CRLF copy splits identically to the LF original.
- [x] **The YAML subset.** Plain, single-quoted and double-quoted scalars; inline lists, including `[]` and items with spaces
      (`[Founder, TypeDBLite maintainers]`); `key:` followed by `- item` lines; `#` comment lines. A date such as `2026-12-02`
      stays a string
      *Evidence:* *Evidence:* 13 specs in `yaml-subset.spec.ts`: three quote styles, dates/numbers/booleans stay strings, escapes, trailing comments, `[]`, spaced items, quoted items, `- item` lists, comment lines.
- [x] **Malformed is named, never thrown.** A nested map, an anchor or alias, a `|` or `>` block scalar, a tab for indentation, an
      unterminated bracket or quote, and an unclosed block each give no facets and **one named problem** with the file, the line
      and the reason. The document is still extracted from the rest of the file
      *Evidence:* *Evidence:* 12 table-driven specs (nested map, nested map in a list, anchor, alias, literal and folded block scalar, tab, unterminated bracket and both quotes, text after a quote, empty item) each give no entries and one problem with file, line and reason; the unclosed block is covered under Splitting. The document-level 'still extracted' part lands with `extractDocument`.
- [x] **The header-block fallback**, only when there is no front matter: the H1 and the `- **Label:** value` lines up to the first
      `##` or rule, with a wrapped value joined, and nothing lower in the file ever read as a claim
      *Evidence:* *Evidence:* 7 specs in `header-block.spec.ts` over an ADR-009-shaped header: label to key, wrapped value joined, nothing read below the first `##`, rule or fence, no H1 first gives nothing, bold line without a label colon skipped.
- [x] *Checked to fail:* a `status:` placed below the first heading is not read; a closing `---` removed gives the unclosed-block
      problem; a CRLF copy of a fixture extracts to exactly what the LF copy does
      *Evidence:* *Evidence:* `metadata.spec.ts` holds all three. Mutations: removing the header block's end test turned 5 specs red (header-block.spec.ts); removing CRLF normalisation turned 4 red (front-matter.spec.ts); both restored, 65 specs pass.

## The document

- [x] **Title** (Q3): the front matter's `title`, then the H1, then the file name
      *Evidence:* *Evidence:* 5 specs in `title.spec.ts`: front matter title wins, H1 when none or empty, closing hashes dropped, a `#` inside a code fence is not the title, file name last.
- [x] **Kind** (D5): a front-matter `kind` that is one of `DOCUMENT_KINDS` wins; an unknown one is a problem and the path rule is used.
      The path rule, with **every directory check before any filename check**: `docs/memories/` and `docs/memory/` are `memory`,
      `docs/standards/` is `standard`, `docs/content/` is `content`, then `adr-NNN-…` is `adr`, `VISION.md` is `vision`,
      `*.initiative.md`, `*.feature.md`, `checklist.md`, `summary.md`, else `note`
      *Evidence:* *Evidence:* `kind.spec.ts`: 12 path cases, directory-before-filename cases, front-matter kind wins (case-insensitive), unknown kind is an `unknown-kind` problem with the path rule used. `DOCUMENT_KINDS` is imported from the document store, not copied.
- [x] **Id and path** (D6): `namespacedId(local, namespace)`; an ADR's local id is its file name without `.md`, every other
      document's is its project-relative path without a leading `docs/` and without `.md`; the path is project-relative with
      **forward slashes on every platform** (a Windows path in, the same document out)
      *Evidence:* *Evidence:* `identity.spec.ts`: ADR id is the file name in any folder; other ids are the path minus a leading `docs/` and `.md`; a Windows path gives the identical document; empty path, bad namespace and a colon throw.
- [x] **Facets** (D4): a key becomes the facet name, lower-cased; a scalar gives one facet and a list **one per item**; every value
      goes through `normaliseFacet`; a key that cannot be a facet name (it contains `:`, or is empty) is a named problem, not a
      throw
      *Evidence:* *Evidence:* `facets.spec.ts`: scalar gives one, list of three gives three, `normaliseFacet` lower-casing, empty values give none, a name with `:` or empty is an `invalid-facet-name` problem and the other keys are kept.
- [x] *Checked to fail:* a memory file named `adr-052-…` is `memory` and not `adr`; a front-matter `kind: nonsense` is a problem and
      falls back to the path; a list of three gives three facets and not one
      *Evidence:* *Evidence:* three mutations, each restored: checking `adr-NNN` before the directories failed 'a memory named adr-052-… is a memory'; accepting an unknown kind without a fallback failed 'names an unknown kind and falls back to the path'; joining a list into one facet failed 'one facet per item of a list' and the repeat spec. 103 specs pass after.

## References and links

- [x] **The closed list of reference keys** (D7) is a constant in the library: `extends`, `amends`, `supersedes`, `superseded-by`,
      `implements`, `depends-on`, `decided-by`, `operationalises`, `operationalised-by`, `constrained-by`, `applies-to`, `feature`,
      `features`. A reference key's values are also facets (the raw token)
      *Evidence:* *Evidence:* `references.spec.ts` pins the thirteen names in order, rejects `related-to`, and shows a reference value is both an edge candidate and a facet.
- [x] **Resolution against a set of known documents** (the function takes the set; it reads no store): a token resolves to the one
      document whose local id equals it, or starts with it and a `-`, or whose file name without its kind suffix equals it.
      **Zero or several matches is a named problem and draws no edge.** A document referring to itself draws none
      *Evidence:* *Evidence:* `resolve-reference.spec.ts` (11 specs): prefix+hyphen, equals, kind-suffix stem, case-insensitive, `adr-00` does not match `adr-008-…`, none = unresolved, two = ambiguous with candidates, self = no edge and no problem.
- [x] **Link extraction**: inline `[text](target.md#fragment)` links to `.md` files, fragment dropped, an optional `"title"` after
      the target, an angle-bracketed target, `%20` decoded. **Not** links: external URLs, an anchor alone, images, anything inside
      a fenced code block, anything inside an inline code span (this repository's ADR-016 has such an example)
      *Evidence:* *Evidence:* `links.spec.ts` (12 specs): fragment/query dropped, three title forms, angle target, `%20`, nested brackets and image-in-link; not links: external, anchor, non-md, image, fenced code (both fence characters, length rules), inline code span incl. double-backtick; line numbers survive a fence.
- [x] **Link resolution** by normalising the target against the file's own path; a target that leaves the project root, or matches no
      known document, is a named problem and draws no edge
      *Evidence:* *Evidence:* `resolve-link.spec.ts` (10 specs): normalised against the file's directory, `..` collapsed, a Windows separator, a leading slash from the root; outside the root and no-such-document are each an `unresolved-link` problem with file, line and reason; a self-link is no edge and no problem.
- [x] *Checked to fail:* `extends: [adr-008]` resolves to the ADR whose file starts `adr-008-`; two matches give the ambiguity problem;
      a link inside backticks gives no edge
      *Evidence:* *Evidence:* `edges.spec.ts` chains text to references to resolution. Mutations, each restored: dropping the prefix-and-hyphen rule turned 7 specs red; raising the ambiguity threshold turned 2 red; not blanking code spans turned 2 red (links.spec.ts and edges.spec.ts). 145 specs pass after.

## The sweep

Two sweeps, because a count asserted over a corpus that grows every week would fail for no reason.

- [x] **A frozen fixture corpus** (a committed copy of representative documents, including each trap above and one of every kind) with
      **exact** expected counts: documents by kind, references, links, edges that resolve, and problems by type
      *Evidence:* *Evidence:* `fixture-corpus.spec.ts` over 21 committed files under `libs/doc-ingest/domain/test/fixtures/corpus`: 21 documents (adr 5, note 7, one of each other kind), 11 references, 9 links, 14 edges (links-to 6, feature 4, amends, implements, decided-by, applies-to 1 each), 8 problems by type with file and line; a CRLF copy of the whole corpus gives identical extractions, edges and problems. The fixtures are not packed (check-packages: 23 files, none under test/).
- [x] **A live sweep over this repository's own `docs/`**, asserting invariants and no counts: every `.md` file extracts and none
      throws; every `kind` is one of the store's; **every `status` is in the vocabulary the test owns** (starting from `complete`,
      `accepted`, `active`, `in-progress`, `proposed`); no malformed front matter; the number extracted equals the number of files
      *Evidence:* *Evidence:* `repository-docs.spec.ts` extracts every `.md` under `docs/` (count equals the files found, over 50, none throws), every id distinct, and `violations()` (in `test/invariants.ts`) is empty: kinds are the store's, statuses are in the vocabulary the sweep owns, every front-matter key is expected, and no malformed-front-matter, unknown-kind or invalid-facet-name problem. No counts asserted.
- [x] 🔴 *Checked to fail, each by name:* a fixture with a status outside the vocabulary; a fixture with an unknown `kind`; a
      reference key outside the closed list that the sweep is told to expect; a deleted file that a fixture still links to
      *Evidence:* *Evidence:* `sweep-fails.spec.ts` has one named spec each for a status outside the vocabulary, an unknown kind (and malformed front matter), a key outside the list the sweep expects (still no edge when told to expect it) and a deleted link target. Mutations, each restored: the status check disabled failed 'a status outside the vocabulary'; the key check disabled failed 'a key outside the closed list'; the metadata-problem check disabled failed 'an unknown kind' and 'malformed front matter'. 177 specs pass.

## Decisions this phase takes (record each in the summary)

ADR-016 sets the bounds; these are inside them.

- [x] An **empty scalar** (`key:` with nothing after it and no list under it): no facet, or a facet with an empty value
      *Evidence:* *Decision:* no facet, no problem (summary, 'An empty scalar gives no facet'). Specs: `yaml-subset.spec.ts` 'a key with nothing after it and no list' and `facets.spec.ts` 'no facet for an empty scalar, an empty list or an empty item'.
- [x] A **duplicate key** in one block: the last wins, or a named problem
      *Evidence:* *Decision:* a named problem. Specs: `yaml-subset.spec.ts` 'a key that appears twice' (two cases, one ignoring case).
- [x] A **comma inside a quoted item** of an inline list: supported, or malformed
      *Evidence:* *Decision:* supported. Specs: `yaml-subset.spec.ts` 'a comma inside a quoted item' (both quote styles; unquoted still splits).
- [x] The **shape of the output** (`extractDocument`'s result: the document, the references, the links, the problems) and of a problem
      (its type, file, line and detail), since Phase 02's report is built from it
      *Evidence:* *Evidence:* recorded in the summary; `extract.spec.ts` (10 specs) pins the document, references, links and problems, determinism, CRLF equality, the throw cases, and `resolveEdges` ids, labels, de-duplication and unresolved problems.
- [x] The **reference-style link** (`[text][ref]`): out of this phase and recorded under Deferred, or in
      *Evidence:* *Decision:* Deferred (summary). A grep of `docs/` finds no `[ref]: x.md` definition, so nothing is lost. Added to the feature's Deferred list at the exit gate.

## Exit gate

The standard's gate, with a new library and a new dependency edge, so **from a clean tree**:

- [x] Delete every `out/` and `*.tsbuildinfo`, then `npm run gate` is green: build, typecheck, tests with the coverage floor,
      WASM, browser, e2e
      *Evidence:* *Evidence:* `npm run gate` on Node 24.19.0 / Linux, 14 of 14 steps, EXIT 0 (the gate deletes every out/ and tsbuildinfo first). Other legs run in CI.
- [x] The library's own coverage meets the floor (80% of lines, statements and functions, enforced in CI), with no file excluded to
      get there beyond the shared config's `index.ts` and spec exclusions
      *Evidence:* *Evidence:* with `CI=true`: 98.02% statements, 94.71% branches, 100% functions, 99.64% lines; no exclusions beyond the shared config.
- [x] 🔴 The conformance run is unchanged at **1742 of 1756**
      *Evidence:* *Evidence:* baseline.json sums to 1742; the gate's report card passed; `git diff main` is empty for libs/conformance, libs/runtime and libs/language.
- [x] CI dispatched on the phase branch passes on every required leg, Windows included
      *Evidence:* *Evidence:* CI run 47041769429 on `phase/doc-ingest/01-extraction` succeeded on every job, Windows gate and clean room included; PR title run 47041773214 succeeded.
- [x] `summary.md`: the goal, the scope, what was built, the exit evidence, the decisions above, the handoff to Phase 02
      *Evidence:* *Evidence:* completed, with the exit evidence, measurements, what differed and the Phase 02 handoff.
- [x] The feature document's Phase Plan row becomes `Complete` and links the summary; Deferred is updated
      *Evidence:* *Evidence:* row 01 links the summary (marked Complete, pending CI and merge); three Deferred entries added.
- [x] Merged into `feat/doc-ingest`, and the phase branch deleted
      *Evidence:* *Evidence:* PR #171 merged as `ad5cd4f` (merge commit); local and remote phase branch deleted.

## Out of scope

- Any file or store access: the corpus reader, the ingest command, the report, `document.update`, the revision. **Phase 02**
- The graph: edges are *resolved* here and **written** in Phase 03
- The extension
