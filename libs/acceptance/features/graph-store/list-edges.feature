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

  Scenario: A page is a slice of the edges in id order, and the total is the whole
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    And Martha has added the node "c" labelled "C" to the graph "docs"
    And Martha has connected "b" to "c" as the edge "b-c"
    And Martha has connected "a" to "c" as the edge "a-c"
    And Martha has connected "a" to "b" as the edge "a-b"
    When Martha lists the edges of the graph "docs" with a limit of 2 and an offset of 1
    Then the edge listing shows, in order: "a-c, b-c"
    And the edge listing matched 3 edges in all

  Scenario: A page past the end is empty, and the total is still the whole
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    And Martha has connected "a" to "b" as the edge "a-b"
    When Martha lists the edges of the graph "docs" with a limit of 5 and an offset of 4
    Then the edge listing shows, in order: ""
    And the edge listing matched 1 edge in all

  Scenario: A limit of zero is refused
    Given Martha has created the graph "docs" named "Documentation"
    When Martha lists the edges of the graph "docs" with a limit of 0
    Then the store refuses it, saying "positive whole number"
