Feature: Create a graph
  Scenario: A graph that is created can be read back
    When Martha creates the graph "docs" named "Documentation"
    Then the graph "docs" is named "Documentation"

  Scenario: A graph id that is already taken is refused
    Given Martha has created the graph "docs" named "Documentation"
    When Martha creates the graph "docs" named "Another"
    Then the store refuses it, saying "already exists"
    And the graph "docs" is named "Documentation"
