Feature: List the edges of a graph
  Scenario: A new graph has no edges
    Given Martha has created the graph "docs" named "Documentation"
    Then the graph "docs" has no edges

  Scenario: Every edge between the graph's nodes is listed
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    And Martha has added the node "c" labelled "C" to the graph "docs"
    And Martha has connected "a" to "b" as the edge "a-b"
    And Martha has connected "b" to "c" as the edge "b-c"
    Then the graph "docs" has the edges:
      | edgeId | sourceNodeId | targetNodeId |
      | a-b    | a            | b            |
      | b-c    | b            | c            |
