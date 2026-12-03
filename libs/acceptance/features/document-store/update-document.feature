Feature: Update a document
  Scenario: An update replaces the content and moves the revision on
    Given Martha has added the document "guide-1" titled "First title" with the body "First body."
    When Martha updates the document "guide-1" to the title "Second title"
    Then the update changed the document
    And the update reports the revision the document now has
    And the document "guide-1" has the title "Second title"
    And the document "guide-1" is at revision generation 2

  Scenario: Every field can be replaced, facets and tags included
    Given Martha has added the document "guide-1" titled "A guide" of kind "note" with the facets:
      | name   | value |
      | status | draft |
    When Martha updates the document "guide-1" to have the facets:
      | name   | value    |
      | status | accepted |
    And Martha updates the document "guide-1" to have the tag "reviewed"
    Then the document "guide-1" has the tag "reviewed"
    And the document "guide-1" is at revision generation 3

  Scenario: A kind can be replaced
    Given Martha has added the document "guide-1" titled "A guide" of kind "note"
    When Martha updates the document "guide-1" to the kind "adr"
    Then the document "guide-1" has the kind "adr"

  Scenario: A body can be replaced, and an update replaces the whole document, not one field of it
    Given Martha has added the document "guide-1" titled "Kept?" of kind "adr" with the body "Old."
    When Martha updates the document "guide-1" to the body "New."
    Then the document "guide-1" has the body "New."
    And the document "guide-1" has the title "guide-1"

  Scenario: Updating to the same content writes nothing
    Given Martha has added the document "guide-1"
    When Martha updates the document "guide-1" to its own content again
    Then the update changed nothing
    And the document "guide-1" is at revision generation 1

  Scenario: An id nothing holds is refused rather than added
    When Martha updates the document "never-added" to the title "Anything"
    Then the store refuses it, saying "nothing to update"
    And there is no document "never-added"

  Scenario: A caller cannot supply a revision
    Given Martha has added the document "guide-1"
    When Martha updates the document "guide-1" supplying the revision "9-00000000000000000000000000000000"
    Then the store refuses it, saying "calculated by the store"
    And the document "guide-1" is at revision generation 1
