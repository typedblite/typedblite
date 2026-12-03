Feature: Delete a node
  Scenario: A deleted node is no longer in its graph
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    When Martha deletes the node "a"
    Then the graph "docs" has the nodes:
      | nodeId | label |
      | b      | B     |
