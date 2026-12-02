# ADR-002: A Scope for the Composition Root

- **Status:** Accepted
- **Date:** 2026-09-01

> A fictional decision record, written for this test suite.

## Context

Two contexts, each with its own domain, application and infrastructure layers, are served by one
binary. Something has to compose them, and that something needs a clear scope: what it may know, and
what it must leave to the contexts.

## Decision

1. **The composition root composes runtime modules and never reaches past them.** Each module opens
   its own store, creates its own directory and refuses to guess a location.
2. **The root finds the project and gives each store its own path beneath it.** Neither context knows
   which project it is in.
3. **Operations keep the names their contexts gave them.** The root concatenates the two lists and
   translates nothing, so an operation cannot behave differently depending on how it was reached.
4. **Composition is conditional.** Without a project, every operation is still listed and running one
   explains what is missing.

## Consequences

- A new context is one more import in the composition.
- The root has no code of its own that a context's behaviour could drift into.
