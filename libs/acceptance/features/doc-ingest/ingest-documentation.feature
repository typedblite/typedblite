Feature: Ingest documentation
  Scenario: A folder of Markdown becomes documents, counted by kind
    Given the project has the file "docs/architecture/adr-001-storage.md" with:
      """
      ---
      kind: adr
      status: accepted
      ---
      # Storage
      """
    And the project has the file "docs/planning/p/checklist.md" with:
      """
      # A checklist
      """
    When Martha ingests "docs"
    Then the ingest read 2 files
    And the ingest added 2, updated 0 and left 0 unchanged
    And the ingest counted 1 document of kind "adr"
    And the ingest counted 1 document of kind "checklist"
    And the stored document "acme:adr-001-storage" has the title "Storage"
    And the stored document "acme:adr-001-storage" is at revision generation 1

  Scenario: Ingesting the same folder again writes nothing and moves no revision
    Given the project has the file "docs/a.md"
    And Martha has ingested "docs"
    When Martha ingests "docs"
    Then the ingest added 0, updated 0 and left 1 unchanged
    And the stored document "acme:a" is at revision generation 1

  Scenario: A changed file updates its document in place
    Given the project has the file "docs/a.md" with:
      """
      # First title
      """
    And Martha has ingested "docs"
    When the file "docs/a.md" now says:
      """
      # Second title
      """
    And Martha ingests "docs"
    Then the ingest added 0, updated 1 and left 0 unchanged
    And the stored document "acme:a" has the title "Second title"
    And the stored document "acme:a" is at revision generation 2

  Scenario: A single file replaces its document and sweeps nothing
    Given the project has the file "docs/a.md"
    And the project has the file "docs/b.md"
    And Martha has ingested "docs"
    And the file "docs/b.md" is removed from the project
    When Martha ingests "docs/a.md"
    Then the ingest read 1 file
    And the ingest retired nothing
    And the stored document "acme:b" is at revision generation 1

  Scenario: A folder retires the documents it no longer holds, and nothing outside it
    Given the project has the file "docs/a/one.md"
    And the project has the file "docs/a/two.md"
    And the project has the file "docs/b/other.md"
    And Martha has ingested "docs"
    And the file "docs/a/two.md" is removed from the project
    And the file "docs/b/other.md" is removed from the project
    When Martha ingests "docs/a"
    Then the ingest retired "acme:a/two"
    And there is no stored document "acme:a/two"
    And the stored document "acme:b/other" is at revision generation 1

  Scenario: A folder run retires a document someone added by hand under it, and says so
    Given Martha has added the document "handmade"
    And the project has the file "docs/a.md"
    When Martha ingests "docs"
    Then the ingest retired "default:handmade"
    And there is no stored document "default:handmade"

  Scenario: A single-file run leaves a hand-added document alone
    Given Martha has added the document "handmade"
    And the project has the file "docs/a.md"
    When Martha ingests "docs/a.md"
    Then the ingest retired nothing
    And the stored document "default:handmade" has the title "handmade"

  Scenario: Directories the walk skips are named in the report
    Given the project has the file "docs/kept.md"
    And the project has the file "docs/node_modules/pkg/readme.md"
    When Martha ingests "docs"
    Then the ingest read 1 file
    And the ingest named "docs/node_modules" as excluded

  Scenario: A malformed file is stored with a problem beside it, and the run succeeds
    Given the project has the file "docs/bad.md" with:
      """
      ---
      kind: [unclosed
      ---
      # Bad
      """
    And the project has the file "docs/odd.md" with:
      """
      ---
      kind: poem
      ---
      # Odd
      """
    When Martha ingests "docs"
    Then the ingest added 2, updated 0 and left 0 unchanged
    And the ingest reported malformed front matter in "docs/bad.md"
    And the ingest reported an unknown kind in "docs/odd.md"

  Scenario: A single-file ingest resolves a link to a document ingested earlier
    Given the project has the file "docs/a.md" with:
      """
      # A
      [b](./b.md)
      """
    And the project has the file "docs/b.md"
    And Martha has ingested "docs"
    When Martha ingests "docs/a.md"
    Then the ingest reported no unresolved links

  Scenario: A link to a document that was never ingested is reported, not fatal
    Given the project has the file "docs/a.md" with:
      """
      # A
      [b](./b.md)
      """
    When Martha ingests "docs/a.md"
    Then the ingest added 1, updated 0 and left 0 unchanged
    And the ingest reported an unresolved link in "docs/a.md" on line 2

  Scenario: A reference that names several documents is reported as ambiguous
    Given the project has the file "docs/architecture/adr-001-one.md"
    And the project has the file "docs/architecture/adr-001-two.md"
    And the project has the file "docs/x.md" with:
      """
      ---
      extends: adr-001
      ---
      # X
      """
    When Martha ingests "docs"
    Then the ingest reported an ambiguous reference in "docs/x.md"

  Scenario: A path nothing holds is refused
    When Martha ingests "docs/missing"
    Then the store refuses it, saying "not found"

  Scenario: A path outside the project is refused, and nothing is read
    When Martha ingests "../elsewhere"
    Then the store refuses it, saying "outside the project"

  Scenario: A file that is not Markdown is refused by name
    Given the project has the file "docs/notes.txt"
    When Martha ingests "docs/notes.txt"
    Then the store refuses it, saying "docs/notes.txt"

  Scenario: Each document becomes a node carrying its facets and revision, and each reference an edge with a label
    Given the project has the file "docs/architecture/adr-001-first.md" with:
      """
      ---
      kind: adr
      status: accepted
      ---
      # First
      """
    And the project has the file "docs/architecture/adr-002-second.md" with:
      """
      ---
      kind: adr
      status: proposed
      extends: [adr-001]
      ---
      # Second

      See [the first](adr-001-first.md).
      """
    When Martha ingests "docs"
    Then the ingest added 2 nodes and 2 edges
    And the documentation graph has the nodes "acme:adr-001-first, acme:adr-002-second"
    And the node "acme:adr-001-first" carries the facet "status" with the value "accepted"
    And the node "acme:adr-001-first" is at the revision of its document
    And the documentation graph has the edges "acme:adr-002-second|extends|acme:adr-001-first, acme:adr-002-second|links-to|acme:adr-001-first"
    And the edge "acme:adr-002-second|extends|acme:adr-001-first" is labelled "extends"
    And the edge "acme:adr-002-second|links-to|acme:adr-001-first" is labelled "links-to"

  Scenario: Ingesting the same folder again writes nothing to the graph either
    Given the project has the file "docs/a.md"
    And the project has the file "docs/b.md" with:
      """
      # B
      [a](a.md)
      """
    And Martha has ingested "docs"
    When Martha ingests "docs"
    Then the ingest wrote nothing to the graph
    And the ingest left 2 nodes and 1 edge unchanged

  Scenario: A node follows its document's revision, and its edges stay
    Given the project has the file "docs/a.md" with:
      """
      # A
      """
    And the project has the file "docs/b.md" with:
      """
      # B
      [a](a.md)
      """
    And Martha has ingested "docs"
    When the file "docs/a.md" now says:
      """
      # A, edited
      """
    And Martha ingests "docs"
    Then the node "acme:a" is at the revision of its document
    And the stored document "acme:a" is at revision generation 2
    And the documentation graph has the edges "acme:b|links-to|acme:a"

  Scenario: An edge the text no longer draws is deleted
    Given the project has the file "docs/a.md"
    And the project has the file "docs/b.md" with:
      """
      # B
      [a](a.md)
      """
    And Martha has ingested "docs"
    When the file "docs/b.md" now says:
      """
      # B, with no link
      """
    And Martha ingests "docs"
    Then the documentation graph has no edges
    And the documentation graph has the nodes "acme:a, acme:b"

  Scenario: A folder that retires a document removes its node and every edge touching it
    Given the project has the file "docs/a.md"
    And the project has the file "docs/b.md" with:
      """
      # B
      [a](a.md)
      """
    And the project has the file "docs/c.md" with:
      """
      # C
      [b](b.md)
      """
    And Martha has ingested "docs"
    And the file "docs/b.md" is removed from the project
    When Martha ingests "docs"
    Then the documentation graph has the nodes "acme:a, acme:c"
    And the documentation graph has no edges

  Scenario: A reference that matches nothing draws no edge
    Given the project has the file "docs/a.md" with:
      """
      ---
      kind: adr
      extends: [adr-404]
      ---
      # A
      """
    When Martha ingests "docs"
    Then the documentation graph has no edges
    And the ingest reported an unresolved reference in "docs/a.md"
