Feature: Delete an edge
  Scenario: A deleted edge is gone and the nodes stay
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    And Martha has connected "a" to "b" as the edge "a-b"
    When Martha deletes the edge "a-b"
    Then the graph "docs" has no edges
    And the graph "docs" has the nodes:
      | nodeId | label |
      | a      | A     |
      | b      | B     |

  Scenario: Only the named edge goes
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    And Martha has connected "a" to "b" as the edge "a-extends-b" labelled "extends"
    And Martha has connected "a" to "b" as the edge "a-links-b" labelled "links-to"
    When Martha deletes the edge "a-extends-b"
    Then the graph "docs" has the edges:
      | edgeId    | sourceNodeId | targetNodeId |
      | a-links-b | a            | b            |

  Scenario: An edge that is not stored is refused
    Given Martha has created the graph "docs" named "Documentation"
    When Martha deletes the edge "never-connected"
    Then the store refuses it, saying "No edge with id"
