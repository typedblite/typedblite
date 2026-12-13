Feature: Remove a document
  @change-log
  Scenario: A removed document can no longer be read or found
    Given Martha has added the document "adr-001" titled "Storage engine" with the body "SQLite keeps every revision."
    When Martha removes the document "adr-001"
    Then there is no document "adr-001"
    And a search for the text "revision" finds no documents

  @typedb-server
  Scenario: On a TypeDB server, a removed document can no longer be read
    Given Martha has added the document "adr-001" titled "Storage engine" with the body "SQLite keeps every revision."
    When Martha removes the document "adr-001"
    Then there is no document "adr-001"

  Scenario: Other documents are left alone
    Given Martha has added the document "adr-001"
    And Martha has added the document "adr-002"
    When Martha removes the document "adr-001"
    Then the document "adr-002" has the title "adr-002"

  Scenario: A removed id can be added again
    Given Martha has added the document "adr-001"
    And Martha has removed the document "adr-001"
    When Martha adds the document "adr-001" titled "Second time"
    Then the document "adr-001" has the title "Second time"
