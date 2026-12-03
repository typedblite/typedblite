Feature: List documents
  Scenario: An empty store lists nothing
    When Martha lists the documents
    Then the listing shows, in order: ""
    And the listing matched 0 documents in all

  Scenario: Documents are listed in id order, whatever order they were added in
    Given Martha has added the document "planning/c"
    And Martha has added the document "planning/a"
    And Martha has added the document "planning/b"
    When Martha lists the documents
    Then the listing shows, in order: "planning/a, planning/b, planning/c"

  Scenario: An entry carries its title, kind, path, facets and revision, and no body
    Given Martha has added the document "adr-1" titled "Storage" of kind "adr" with the facets:
      | name   | value    |
      | status | accepted |
    When Martha lists the documents
    Then the listing entry "adr-1" carries its title "Storage", kind "adr" and path "docs/adr-1.md"
    And the listing entry "adr-1" carries the facet "status" with the value "accepted"
    And the listing entry "adr-1" is at revision generation 1
    And the listing entry "adr-1" carries no body

  Scenario: An updated document is listed at its new revision
    Given Martha has added the document "adr-1"
    And Martha has updated the document "adr-1" to the title "Changed"
    When Martha lists the documents
    Then the listing entry "adr-1" is at revision generation 2

  Scenario: A page is a limit and an offset, and the total is the whole match
    Given Martha has added the document "d-1"
    And Martha has added the document "d-2"
    And Martha has added the document "d-3"
    When Martha lists the documents with a limit of 2 and an offset of 1
    Then the listing shows, in order: "d-2, d-3"
    And the listing matched 3 documents in all

  Scenario: A kind narrows the listing
    Given Martha has added the document "n-1" titled "A note" of kind "note"
    And Martha has added the document "a-1" titled "An ADR" of kind "adr"
    When Martha lists the documents of kind "adr"
    Then the listing shows, in order: "a-1"

  Scenario: A path prefix lists a folder, which is how a folder is retired
    Given Martha has added the document "planning/a"
    And Martha has added the document "planning/b"
    And Martha has added the document "notes/c"
    When Martha lists the documents under the path "docs/planning/"
    Then the listing shows, in order: "planning/a, planning/b"
    And the listing matched 2 documents in all

  Scenario: A limit that is not positive is refused
    When Martha lists the documents with a limit of 0
    Then the store refuses it, saying "limit"
