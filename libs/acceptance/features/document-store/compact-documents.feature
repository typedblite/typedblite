Feature: Compact documents
  Compaction drops the engine's superseded revisions of documents. It never changes a document's current content.

  Scenario: Compacting an empty store reports nothing to do
    When Martha compacts the documents
    Then the compaction saw 0 documents

  Scenario: Compacting reports the documents it saw and leaves them readable
    Given Martha has added the document "adr-001" titled "Storage engine"
    And Martha has added the document "adr-002" titled "Sync"
    When Martha compacts the documents
    Then the compaction saw 2 documents
    And the document "adr-001" has the title "Storage engine"
    And the document "adr-002" has the title "Sync"
