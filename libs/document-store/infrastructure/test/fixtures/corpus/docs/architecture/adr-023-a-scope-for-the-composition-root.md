# ADR-023: A Scope for the Composition Root

- **Status:** Accepted
- **Date:** 2026-08-31
- **Decision owners:** LeanAgileOS maintainers
- **Extends:** [ADR-011](adr-011-scm-as-a-bounded-context.md) Decision 1 — the dependency direction
  it protects is unchanged; a scope is added **above** the existing ones rather than a hole punched
  through them
- **Implements:** [ADR-017](adr-017-globally-installed-repo-agnostic-cqrs-apps.md) Decision 9, as
  amended 2026-08-31
- **Feature:** [MVP Workspace Init](../planning/mvp-workspace-init/mvp-workspace-init.feature.md)

> ✅ **Accepted by the founder, 2026-08-31.** Drafted by Phase 03 alongside the work that forced it,
> and held at Proposed until a person accepted it — as ADR-020 and ADR-021 were.
>
> 🔴 **Prior-art search could not run** — this repository's documents are outside `docs-store`'s
> corpus. Disk substitute run over `docs/architecture/*.md` for *scope*; the hits are ADR-001 and
> ADR-011, both cited here. Standing parking-lot item.

---

## Context

ADR-017 Decision 9, as amended, makes `mvp` a **composition-root Domain CQRS App** over the bounded
contexts — SCM, Skills, and the rest as they grow a tool surface.

**The scope tags make that impossible.** SCM is `scope:tooling`; Skills is `scope:platform`; and
`eslint.config.mjs` allows each to depend only on itself and `scope:shared`. Tagging `mvp` either way
forbids half of what it must compose. This is not a lint nuisance — it is
[ADR-011](adr-011-scm-as-a-bounded-context.md) Decision 1 working exactly as intended: *"a product
feature importing repository governance is a dependency pointing exactly the wrong way"*.

Discovered by building the composition root, not by reading the rules: `nx run mvp:lint` refused it.

## Decision

**1. A new scope, `scope:composition-root`.** It may depend on `scope:tooling`, `scope:platform`,
`scope:shared` and itself.

**2. 🔴 Nothing may depend on it**, and that constraint is what makes this a scope rather than a
hole. A composition root is a leaf: it assembles binaries and is imported by nobody. The danger
ADR-011 D1 names — a product feature reaching for repository governance — is unreachable through a
scope no product feature may import.

**3. `apps/tooling/mvp` carries it**, and is the only thing that does today. A second composition
root spanning both halves would qualify; nothing else does merely by being an app.

**4. Directory placement does not change.** `mvp` stays under `apps/tooling/` — the tag carries the
meaning, not the path, as it already does elsewhere in this repository.

## Consequences

### Positive

- **The composition root becomes expressible** without weakening the rules it sits above. SCM still
  cannot import Skills, and Skills still cannot import SCM.
- **The arrow is one-way and enforced.** The rule permits `composition-root → *`, and no rule permits
  `* → composition-root`.
- **The umbrella has a name.** `mvp` was neither a platform capability nor repository governance, and
  the tag vocabulary had no word for that.

### Negative / Constraints

- **A third scope to reason about.** Every future app must now choose among platform, tooling and
  composition root, and the wrong choice fails at lint rather than at review.
- 🔴 **It is only safe while nothing depends on it.** If a library is ever tagged
  `scope:composition-root` so that something may import it, this decision has been misread and the
  boundary is gone. The tag belongs on **apps**.
- **`api-gateway` is a composition root too, and is not tagged this way.** It composes Workflow, IAM
  and Organization — all `scope:platform` — so it does not need to span the divide. Retagging it
  would be a change with no problem behind it, and is deliberately not made.

## References

- [ADR-011 — SCM as a bounded context](adr-011-scm-as-a-bounded-context.md)
- [ADR-017 — Domain CQRS Apps are globally installed and workspace-agnostic](adr-017-globally-installed-repo-agnostic-cqrs-apps.md)
- [ADR-001 — Platform boundaries and package conventions](adr-001-platform-boundaries-and-package-conventions.md)

## Notes

- **2026-11-21 (Workstreams Extraction,
  [ADR-106](adr-106-the-pim-suite-moves-to-its-own-repository-codenamed-workstreams.md)):** `api-gateway` no longer
  composes Workflow, and has left this repository with the PIM suite. The Lean-Agile workflow tool is the `workflow`
  app (ADR-106 D4). The bullet above describes the repository before that change and is left as written.
