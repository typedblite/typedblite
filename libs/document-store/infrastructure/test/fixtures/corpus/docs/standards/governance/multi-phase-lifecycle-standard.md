# Multi-Phase Lifecycle Standard

> **Status:** Active · **Created:** 2026-08-27 · **Applies to:** any effort spanning more than one
> session or more than one implementation phase.
>
> Adapted from `singularity`'s Multi-Phase Lifecycle Standard, with this repo's branch discipline
> ([ADR-006](../../architecture/adr-006-protected-long-lived-branches.md)…[ADR-010](../../architecture/adr-010-downstream-branch-cascade-sync.md))
> folded in — that repo's version predates the ladder and says nothing about where a phase branch
> merges.

## The rule

**Multi-phase work has a feature document; every phase has a branch, a checklist, and a summary.**

A phase is not complete until its checklist is done **and** its summary is written. "The code
works" is not the exit condition — the summary is what a later session reads instead of
re-deriving the phase from its diff.

## Artifacts

| Artifact          | Path                                                    | Written                       |
| ----------------- | ------------------------------------------------------- | ----------------------------- |
| Initiative document | `docs/planning/<initiative>/<initiative>.initiative.md` | Before its first feature starts — **only when work spans several features** |
| Feature document  | `docs/planning/<feature>/<feature>.feature.md`          | Before phase 00 starts        |
| Phase checklist   | `docs/planning/<feature>/phases/<NN>-<slug>/checklist.md` | At the start of that phase  |
| Phase summary     | `docs/planning/<feature>/phases/<NN>-<slug>/summary.md`   | At the end of that phase    |
| Register row      | `docs/planning/active-projects.md`                       | When the phase branch is cut |
| Parking-lot entry | The feature doc's **Deferred** section                   | Whenever work is deferred    |

**An initiative document exists only when one is needed**, and its job is the thing a feature
document cannot hold: **the dependency graph between features, and the sequencing that follows from
it**. It does not repeat their goals, and it does not acquire phases of its own — an initiative that
starts describing implementation has become a feature document with the wrong name.

Introduced 2026-09-01, when four features were found to depend on each other in an order no single
feature document could state. Before that the feature was the top unit, and multi-feature work had
its ordering carried in prose or in someone's head.

**Phase checklists are authored when the phase starts, not up front.** A checklist written five
phases early encodes assumptions the intervening phases have already invalidated, and is then
either followed wrongly or quietly ignored. The feature doc's phase table is the forward plan; the
checklist is the contract for the phase actually being worked.

## Branches

```
dev
└── feat/<feature>
    └── phase/<feature>/<NN>-<slug>
```

🔴 **An initiative has no branch.** It is a planning artifact, not a unit of work: its features are
each cut from `dev` in the ordinary way. A branch named for an initiative would be a long-lived
integration branch by another name, which [ADR-010](../../architecture/adr-010-downstream-branch-cascade-sync.md)'s
cascade is not shaped to walk.

The feature branch is cut from `dev`. Each phase branch is cut from the feature branch and merges
back into it — **not** into `dev` directly, which would put half a feature into the integration
branch. The feature branch merges into `dev` when the feature completes.

This is also the cascade parentage ([ADR-010](../../architecture/adr-010-downstream-branch-cascade-sync.md)
Decision 2): a phase branch syncs from its feature branch, never from `dev`.

Both branches carry a register row while live. The feature branch's row is what stops it being
deleted while a phase branch still descends from it
([ADR-008](../../architecture/adr-008-source-branch-deletion-on-merge.md) Decision 4).

## Exit gate

A phase closes when:

- [ ] Every checklist item is ticked, or explicitly struck through with a reason.
- [ ] `summary.md` records goal, scope, what was actually built, exit evidence, and handoff.
- [ ] Lint, test and build are green for what the phase touched.
- [ ] Anything deferred is in the feature doc's **Deferred** section — not only in a commit message.
- [ ] The phase branch is merged into the feature branch and deleted
      ([ADR-008](../../architecture/adr-008-source-branch-deletion-on-merge.md)).
- [ ] The register row is updated to the next phase, or removed.
- [ ] 🔴 **The feature document's phase table is updated** — the phase's row becomes `Complete` and
      its name becomes a link to the `summary.md` just written.

  **The check, until it is automated.** A row claiming `Complete` must have a
  `phases/<NN>-*/summary.md`; a row not claiming it must not.

  🔴 **This is becoming `scm.phase.table.audit`** — a Query in `apps/tooling/scm`, and a gate inside
  `scm.phase.close` — by founder decision 2026-08-31.
  [ADR-016](../../architecture/adr-016-scm-lifecycle-operations.md) makes every *governance*
  operation an operation of that app, and a step nothing verifies is a step that silently stops
  happening. Tracked as Goal 7 of the
  [SCM Lifecycle Operations feature](../../planning/scm-lifecycle-operations/scm-lifecycle-operations.feature.md),
  whose doc carries the design and its one stated limit.

  **Why the item exists.** It was missing until 2026-08-31, and an audit of all ten feature
  documents found **three** had drifted the same way — `typedblite-sync` and
  `typeqlite-language-tooling`, whose tables read *"Not started"* for every phase while both features
  were complete and merged, and `scm-lifecycle-operations`, whose Phase 00 row still read
  *"In progress"* a day after that phase closed.

  Nobody was skipping a step: **the step was not written down**. Each doc was correct against this
  gate and wrong against reality, which is why three independent features drifted identically. The
  table is the forward plan a later session reads first, and a completed feature whose plan says
  nothing has started is worse than no table at all.

## The failure this prevents

Work that spans sessions loses its reasoning between them. The summary is the handoff; without it,
the next session reads the diff and reconstructs intent — which is how a deferred decision gets
silently implemented the other way.
