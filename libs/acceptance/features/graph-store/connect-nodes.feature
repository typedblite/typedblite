Feature: Connect two nodes
  Scenario: An edge between two nodes is listed in their graph
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    When Martha connects "a" to "b" as the edge "a-b"
    Then the graph "docs" has the edges:
      | edgeId | sourceNodeId | targetNodeId |
      | a-b    | a            | b            |

  Scenario: An edge can carry a label, and one without reads without
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    When Martha connects "a" to "b" as the edge "a-extends-b" labelled "extends"
    And Martha connects "b" to "a" as the edge "b-a"
    Then the edge "a-extends-b" of the graph "docs" is labelled "extends"
    And the edge "b-a" of the graph "docs" has no label
