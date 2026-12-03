Feature: List the graphs
  Scenario: A store with no graphs lists none
    When Martha lists the graphs
    Then the graph listing matched 0 graphs in all

  Scenario: Graphs are listed in id order
    Given Martha has created the graph "c" named "C"
    And Martha has created the graph "a" named "A"
    And Martha has created the graph "b" named "B"
    When Martha lists the graphs
    Then the graph listing shows, in order: "a, b, c"
    And the graph listing matched 3 graphs in all

  Scenario: A page is a slice of that order, and the total is the whole
    Given Martha has created the graph "c" named "C"
    And Martha has created the graph "a" named "A"
    And Martha has created the graph "b" named "B"
    When Martha lists the graphs with a limit of 2 and an offset of 1
    Then the graph listing shows, in order: "b, c"
    And the graph listing matched 3 graphs in all
