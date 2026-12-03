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
