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
