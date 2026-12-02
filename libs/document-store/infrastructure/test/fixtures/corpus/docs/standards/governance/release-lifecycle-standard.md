# Release Lifecycle Standard

- **Status:** Active
- **Applies to:** every package published from the repository

> A fictional standard, written for this test suite.

## The standard

A release moves through named stages, and a package is not published until each stage has passed:
build, typecheck, test, check what would be published, and a clean install of the result. The gate
that runs these is the same one a contributor runs locally, so a green local run predicts a green
release.

## Why it is written down

A release process that lives in one person's memory is replicated by hand, and what is replicated by
hand drifts. Writing the stages down is what lets a second person, or a script, perform them and get
the same result.
