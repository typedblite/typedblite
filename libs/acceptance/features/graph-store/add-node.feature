Feature: Add a node
  Scenario: A node that is added is listed in its graph
    Given Martha has created the graph "docs" named "Documentation"
    When Martha adds the node "adr-001" labelled "First decision" to the graph "docs"
    Then the graph "docs" has the nodes:
      | nodeId  | label          |
      | adr-001 | First decision |

  Scenario: A node belongs to the graph it was added to and no other
    Given Martha has created the graph "docs" named "Documentation"
    And Martha has created the graph "other" named "Other"
    When Martha adds the node "adr-001" labelled "First decision" to the graph "docs"
    Then the graph "other" has no nodes

  Scenario: A node can carry facets and the revision it was drawn from
    Given Martha has created the graph "docs" named "Documentation"
    When Martha adds the node "adr-001" labelled "First decision" to the graph "docs" with the facets:
      | name   | value    |
      | Status | Accepted |
      | kind   | adr      |
    Then the node "adr-001" of the graph "docs" has the facets:
      | name   | value    |
      | status | accepted |
      | kind   | adr      |

  Scenario: A node can carry a revision
    Given Martha has created the graph "docs" named "Documentation"
    When Martha adds the node "adr-001" labelled "First decision" to the graph "docs" with the revision "1-abc"
    Then the node "adr-001" of the graph "docs" has the revision "1-abc"

  Scenario: A node with neither reads as it always did
    Given Martha has created the graph "docs" named "Documentation"
    When Martha adds the node "adr-001" labelled "First decision" to the graph "docs"
    Then the node "adr-001" of the graph "docs" has no revision and no facets

  Scenario: A facet whose name carries a colon is refused
    Given Martha has created the graph "docs" named "Documentation"
    When Martha adds the node "adr-001" labelled "First decision" to the graph "docs" with the facets:
      | name | value |
      | a:b  | x     |
    Then the store refuses it, saying "contains ':'"
    And the graph "docs" has no nodes
