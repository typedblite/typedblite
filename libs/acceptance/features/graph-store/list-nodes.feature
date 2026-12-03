Feature: List the nodes of a graph
  Scenario: A new graph has no nodes
    Given Martha has created the graph "docs" named "Documentation"
    Then the graph "docs" has no nodes

  Scenario: Every node of the graph is listed, and none from another graph
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has created the graph "other" named "Other"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    And Martha has added the node "z" labelled "Z" to the graph "other"
    Then the graph "docs" has the nodes:
      | nodeId | label |
      | a      | A     |
      | b      | B     |
