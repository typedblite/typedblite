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
