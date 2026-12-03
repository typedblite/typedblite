Feature: Search documents
  Search finds documents by their text, kind, facets or tags. A search that names none of them is refused, not answered
  with everything.

  Background:
    Given Martha has added the document "adr-001" titled "Storage engine" of kind "adr" with the body "SQLite keeps every revision."
    And Martha has added the document "adr-002" titled "Sync" of kind "adr" with the facets:
      | name   | value    |
      | status | accepted |
    And Martha has added the document "notes-1" titled "Meeting" of kind "note" with the body "We talked about the engine."

  Scenario: By text
    When Martha searches for the text "revision"
    Then the search finds only "adr-001"

  Scenario: By kind
    When Martha searches for the kind "note"
    Then the search finds only "notes-1"

  Scenario: By facet
    When Martha searches for the facet "status" with the value "accepted"
    Then the search finds only "adr-002"

  Scenario: By tag
    Given Martha has added the document "tagged-1" with the tag "meeting"
    When Martha searches for the tag "meeting"
    Then the search finds only "tagged-1"

  Scenario: A search that matches nothing finds nothing
    When Martha searches for the text "zeppelin"
    Then the search finds no documents

  Scenario: A limit cuts the hits and says how many matched
    When Martha searches for the kind "adr" with a limit of 1
    Then the search returns 1 hit out of 2 that matched

  Scenario: A search that names nothing is refused
    When Martha searches with no criteria at all
    Then the store refuses it
