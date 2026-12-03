Feature: Update a node
  Scenario: An update replaces the label, the facets and the revision
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "adr-1" labelled "Old title" to the graph "docs" with the facets:
      | name   | value |
      | status | draft |
    When Martha updates the node "adr-1" of the graph "docs" to the label "New title" with the facets:
      | name  | value    |
      | owner | martha   |
    Then the node "adr-1" of the graph "docs" is labelled "New title"
    And the node "adr-1" of the graph "docs" has the facets:
      | name  | value  |
      | owner | martha |

  Scenario: A revision is replaced, and one that is left out is dropped
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "adr-1" labelled "A decision" to the graph "docs" with the revision "1-aaa"
    When Martha updates the node "adr-1" of the graph "docs" to the label "A decision" with the revision "2-bbb"
    Then the node "adr-1" of the graph "docs" has the revision "2-bbb"
    When Martha updates the node "adr-1" of the graph "docs" to the label "A decision"
    Then the node "adr-1" of the graph "docs" has no revision and no facets

  Scenario: The edges pointing at the node and from it are kept
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has added the node "a" labelled "A" to the graph "docs"
    And Martha has added the node "b" labelled "B" to the graph "docs"
    And Martha has added the node "c" labelled "C" to the graph "docs"
    And Martha has connected "a" to "b" as the edge "a-b"
    And Martha has connected "b" to "c" as the edge "b-c"
    When Martha updates the node "b" of the graph "docs" to the label "B, renamed"
    Then the graph "docs" has the edges:
      | edgeId | sourceNodeId | targetNodeId |
      | a-b    | a            | b            |
      | b-c    | b            | c            |

  Scenario: A node that is not stored is refused, and nothing is added
    Given Martha has created the graph "docs" named "Documentation"
    When Martha updates the node "ghost" of the graph "docs" to the label "Ghost"
    Then the store refuses it, saying "No node with id"
    And the graph "docs" has no nodes
