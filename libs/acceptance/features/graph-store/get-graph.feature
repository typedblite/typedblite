Feature: Get a graph
  Scenario: A graph is returned by its id
    Given Martha has created the graph "docs" named "Documentation"
    Then the graph "docs" is named "Documentation"

  Scenario: An id that was never created gives nothing
    Then there is no graph "never-created"
