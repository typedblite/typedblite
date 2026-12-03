Feature: Delete a node
  Scenario: A deleted node is no longer in its graph
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    When Martha deletes the node "a"
    Then the graph "docs" has the nodes:
      | nodeId | label |
      | b      | B     |

  Scenario: A deleted node takes every edge touching it, outgoing and incoming
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    And Martha has added the node "c" labelled "C" to the graph "docs"
    And Martha has added the node "d" labelled "D" to the graph "docs"
    And Martha has connected "a" to "b" as the edge "a-b"
    And Martha has connected "b" to "c" as the edge "b-c"
    And Martha has connected "c" to "d" as the edge "c-d"
    When Martha deletes the node "b"
    Then the graph "docs" has the edges:
      | edgeId | sourceNodeId | targetNodeId |
      | c-d    | c            | d            |

  Scenario: A node added again after a delete starts with no edges
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    And Martha has connected "a" to "b" as the edge "a-b"
    And Martha has deleted the node "b"
    When Martha adds the node "b" labelled "B again" to the graph "docs"
    Then the graph "docs" has no edges
