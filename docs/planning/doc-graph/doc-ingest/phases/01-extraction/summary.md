---
kind: summary
status: in-progress
feature: doc-ingest
phase: 01-extraction
---

# Phase 01 — Extraction: Summary

**Status:** in progress, written as the phase is built · **Branch:** `phase/doc-ingest/01-extraction` ·
**Checklist:** [checklist.md](checklist.md)

This summary is completed at the phase's close. Until then it holds the decisions the phase takes, written when each is taken
(the checklist's process item), so none is reconstructed from a diff.

## Decisions taken

Each is inside ADR-016's bounds.

- **An empty scalar gives no facet.** `key:` with nothing after it and no list under it, an empty list, and an empty item
  (`''`) each give no facet and no problem. A facet with an empty value would be searchable and meaningless.
- **Every key becomes facets, `title` and `kind` included.** ADR-016 D4 says a key becomes a facet, and names no exception.
  The document's own fields are read from those keys, but a search by facet finds them too. The same name and value twice
  give one facet.
- **Text is normalised before anything reads it:** a leading BOM is dropped and CRLF or a lone CR becomes LF, and the body
  stored is that normalised text, so one file is one revision on every platform.
- **A file with a malformed front-matter block has no facets from it and one problem**, but is still extracted: its body, its
  title and its links stand. Only the first malformation in a block is reported.
- **The header-block fallback is general, not limited to known labels.** Every `- **Label:** value` under the H1 is an entry
  (label lower-cased, spaces as hyphens, the value text as written). Interpreting a value (a status qualifier, a link list) is
  deferred.
- **A document must open with its H1 for the header fallback to apply**, and a file with no H1 first has no header block.
- **A duplicate key is a named problem, not last-wins.** Two `status:` lines in one block make the block malformed (the second
  line is named, keys compared ignoring case), so the author is told rather than one value silently winning.
- **A comma inside a quoted item is supported.** `["one, two", five]` is two items; an unquoted item still ends at its comma.
- **The reference-style link (`[text][ref]` with a `[ref]: target.md` definition) is Deferred.** No document in this
  repository's `docs/` writes one as a link to a Markdown file, and a wrong guess here would draw edges nobody wrote. It
  goes under the feature document's Deferred list at the exit gate, with the trigger: a corpus that uses them.
- **The shape of the output.** `extractDocument({ path, markdown, namespace? })` returns
  `{ document, source, references, links, problems }`: `document` is a `StoredDocument` ready for `document.add` (tags empty),
  `source` says where the metadata came from (`front-matter`, `header-block` or `none`), `references` are `{ key, token, line }`
  and `links` are `{ target, text, line }`, both **as written and unresolved**. Resolving is a second pure step,
  `resolveEdges(extraction, known)`, which takes the set of known documents and returns `{ edges, problems }`, an edge being
  `{ id, from, to, label }` with the ADR's id `<from>|<label>|<to>` and the label the reference key or `links-to`. The same
  relation twice is one edge. A **problem** is `{ type, file, line?, detail }`, where `type` is one of
  `malformed-front-matter`, `unknown-kind`, `invalid-facet-name`, `unresolved-reference`, `ambiguous-reference` and
  `unresolved-link`. Nothing is thrown for a file's contents; only an empty path, a bad namespace or a colon in the path throws.
- **Only front matter's values are references.** A header block's `Extends:` is prose with links and qualifiers in it, so it
  gives facets but no reference edges. The links in its body are still links.
