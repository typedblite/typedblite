---
kind: memory
---

# Merge strategy

Pull requests into `main` are merged with a **merge commit**. Never squash and never rebase-merge.

## Why

The history of this repository is meant to be kept as it was written: each commit, and the merge commit that brings a branch in. A squash discards the commits; a rebase rewrites them and changes their hashes. Imported history (for example the document, graph and data stores moved in from a private repository) must keep its original commits.

## How to apply

- Merge with `gh pr merge <number> --merge`. Do not pass `--squash` or `--rebase`.
- Do not rebase a branch that is already pushed to a pull request, and do not rewrite its commits (`git rebase`, `--amend`, `commit --fixup` plus autosquash) to tidy it up before merging. Add new commits instead.
- This applies to every pull request, including large ones with many commits.
- Merging stays the maintainer's call: do not merge a pull request unless asked to.
