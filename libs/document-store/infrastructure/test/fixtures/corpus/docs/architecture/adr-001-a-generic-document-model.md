# ADR-001: A Generic Document Model

- **Status:** Proposed
- **Date:** 2026-09-01
- **Extends:** adr-000

> A fictional decision record, written for this test suite. It is shaped like the documents the store
> is meant to hold: Markdown with a header block, prose, a table and a code block, and no assumption
> that the store knows what an ADR is.

## Context

The store holds documents of very different shapes. Some carry a status and a date in a header block.
Most carry nothing at all: a checklist, a summary or a plan is identified by its path and its title,
and that is the whole of its metadata. A model that makes `status`, `date` and `deciders` into
required attributes fits the decision records and fails everything else.

Search has to work across all of them. A reader looks for a word they remember from the body, not from
the title, so the full text of every document is indexed. A reader also narrows by kind, by tag and by
an exact facet such as `status:accepted`, and those are different questions from a text match: a
facet is an exact comparison, while text is tokenised, folded for case and ranked.

## Decision

1. **A document is an identified body with optional structure.** It has an id, a title, a kind, a
   path and a body. Facets and tags are optional, and empty is the normal case.
2. **Facets are `name:value` pairs, normalised on the way in.** Both halves are trimmed and
   lower-cased, because a store that keeps `Accepted` and queries `accepted` returns nothing at all
   rather than an error, and a silent empty answer reads as "no matches". CouchDB's Nouveau index has
   this exact property, which is why it is named here.
3. **Tags go through the text index; facets do not.** A tag column is searchable for free. A facet is
   answered by an exact match on the stored attribute, so the two paths are asserted separately.
4. **The id is namespaced.** `<project>:<local-id>`, so two projects that number their records the
   same way can later share a store without colliding.
5. **Path is data.** It is stored and returned, never read from disk by the store.

## The shape on the wire

```json
{
  "documentId": "docs:adr-001-a-generic-document-model",
  "title": "ADR-001: A Generic Document Model",
  "kind": "adr",
  "path": "docs/architecture/adr-001-a-generic-document-model.md",
  "body": "Line one\nLine two with a \"quoted\" word and a back\\slash",
  "facets": [{ "name": "status", "value": "proposed" }],
  "tags": ["document-store"]
}
```

A body is stored byte for byte. This one is deliberately hostile to a string-built query: it contains
double quotes, single quotes, a backslash, a `$variable`, a `${template}` and a `%` sign, because a
store that interpolates the body into its own statement fails on exactly these characters.

```text
match $d isa document, has doc-id "docs:x"; delete $d;
SELECT * FROM thing WHERE name = 'it''s'; -- a comment
C:\temp\notes.md and 100% of the $HOME directory
```

## Alternatives rejected

| Alternative | Why not |
|---|---|
| One attribute per header field | Fits the records that have a header and fails the ones that do not. |
| A relation for each facet | A relation needs a natural key to replicate, and a facet has none: `(document, name, value)` would be synthesised into a string, which is an attribute in a relation's costume. |
| Store the body outside the database | The change log would no longer describe the whole document, and replication would drop the text. |

## Consequences

- Replication carries the whole document, because the body is inside the store.
- The scope of the store stays small: it does not parse Markdown, resolve links or watch a directory.
  Those belong to whatever ingests documents into it.
- A search that is asked nothing is refused rather than answered with the whole corpus, because the
  most convincing wrong answer is a full page of correct-looking hits.
- Search results report a `total` as well as the hits, so a caller handed exactly `limit` hits can tell
  a complete answer from the first page of a longer one.
- Fuzzy and proximity syntax from other engines is refused by name instead of being quietly misread.
