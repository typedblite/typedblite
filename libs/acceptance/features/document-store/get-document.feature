Feature: Get a document
  Scenario: A stored document is returned with everything it was stored with
    Given Martha has added the document "guide-1" titled "A guide" of kind "note" with the body "Hello, store."
    Then the document "guide-1" has the body "Hello, store."

  Scenario: An id that was never added gives nothing
    Then there is no document "never-added"
