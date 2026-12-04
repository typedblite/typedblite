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

  Scenario: A page is a slice of the nodes in id order, and the total is the whole
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "c" labelled "C" to the graph "docs"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "d" labelled "D" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    When Martha lists the nodes of the graph "docs" with a limit of 2 and an offset of 1
    Then the node listing shows, in order: "b, c"
    And the node listing matched 4 nodes in all

  Scenario: A page past the end is empty, and the total is still the whole
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    When Martha lists the nodes of the graph "docs" with a limit of 5 and an offset of 3
    Then the node listing shows, in order: ""
    And the node listing matched 1 node in all

  Scenario: A page counts only the graph's own nodes
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has created the graph "other" named "Other"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "z" labelled "Z" to the graph "other"
    When Martha lists the nodes of the graph "docs" with a limit of 10
    Then the node listing shows, in order: "a"
    And the node listing matched 1 node in all

  Scenario: A limit of zero is refused
    Given Martha has created the graph "docs" named "Documentation"
    When Martha lists the nodes of the graph "docs" with a limit of 0
    Then the store refuses it, saying "positive whole number"
