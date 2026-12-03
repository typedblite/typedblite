Feature: Add a document
  A document is stored under a namespaced id, with its title, kind, path, body, facets and tags.
  The store keeps the id unique and refuses a document that is not well formed.

  Scenario: A document that is added can be read back
    When Martha adds the document "adr-001" titled "First decision" of kind "adr"
    Then the document "adr-001" has the title "First decision"
    And the document "adr-001" has the kind "adr"
    And the document "adr-001" has the path "docs/adr-001.md"

  Scenario: Facets are stored lower-cased
    When Martha adds the document "adr-002" with the facets:
      | name   | value    |
      | Status | Accepted |
    Then the document "adr-002" has the facet "status" with the value "accepted"

  Scenario: Tags are stored lower-cased
    When Martha adds the document "adr-007" with the tag "Storage"
    Then the document "adr-007" has the tag "storage"

  Scenario: An id that is already stored is refused
    Given Martha has added the document "adr-003"
    When Martha adds the document "adr-003"
    Then the store refuses it, saying "already exists"

  Scenario: A document with no title is refused
    When Martha adds the document "adr-004" titled " " of kind "adr"
    Then the store refuses it, saying "needs a title"

  Scenario: A document of a kind the store does not know is refused
    When Martha adds the document "adr-005" titled "Fifth" of kind "nonsense"
    Then the store refuses it, saying "not one of"

  Scenario: An id that has no namespace is refused
    When Martha adds a document whose id is "adr-006" with no namespace
    Then the store refuses it, saying "not namespaced"
