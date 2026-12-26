---
description: How to build, restack, fix and merge stacked pull requests in the Trails repository, with and without the gh stack extension.
---

# Stacked Pull Requests

Use a stack when one change depends on another. Independent changes stay as ordinary single pull requests off `main`. Stacks are driven by the `gh stack` extension for GitHub CLI (`gh extension install github/gh-stack`); GitHub documents its [commands](https://docs.github.com/en/pull-requests/reference/stacked-prs-cli-commands).

## Commands

| Task                                    | Use                                                                 |
| --------------------------------------- | ------------------------------------------------------------------- |
| Start a stack / adopt existing branches | `gh stack init <branch>...`                                         |
| Add the next layer on top               | `gh stack add <branch>` (from the top layer)                        |
| Amend a layer                           | check out the layer, `git commit`, then `gh stack rebase --upstack` |
| Pull trunk and restack                  | `gh stack sync` (or `gh stack rebase`)                              |
| Push the stack                          | `gh stack push`                                                     |
| Open or update the stack's PRs          | `gh stack submit --auto` (drafts by default)                        |
| Link PRs made elsewhere into a stack    | `gh stack link <bottom> ... <top>`                                  |
| Inspect                                 | `gh stack view --short` / `gh stack view --json`                    |
| Merge up to an approved layer           | `gh stack merge <pr>`, only with explicit authority                 |

## Without the extension

Where `gh stack` is unavailable (cloud agent sessions, CI), build the same shape with plain git: one branch per layer, each layer's PR based on the branch below it (the bottom layer bases on `main`), restack with `git rebase --update-refs`, and push only your own unmerged layers with `--force-with-lease`. Then register the chain as a stack with `gh stack link` from a machine that has the extension, or from the GitHub website. Graphite (`gt`) is retired for this repo; do not create new Graphite stacks.

## Fix a lower layer

When performing fixes across stacked branches, prefer the owning branch: check it out, make the focused fix there, commit, then `gh stack rebase --upstack` (or `git rebase --update-refs` without the extension) and verify upward. Do not fold lower-layer fixes into the top layer.

Release intent follows the same rule: the changeset belongs to the layer that changes the package. See [Release Rules Check](../releases/release-rules-check.md#stacked-pull-requests).

## Work in several worktrees

- `gh stack` works across linked worktrees in one clone: all worktrees share one stack state, mutations are serialized, and `gh stack rebase` / `gh stack sync` update clean worktrees in place while refusing dirty or busy ones. Git still forbids checking out one branch in two worktrees, so do not leave a lane branch checked out anywhere a fresh agent worktree will need it; a worker that finds its lane captive should branch from `main` at the same commit and say so.
- Worker worktrees build their own layers (`gh stack add`, `git commit`, `gh stack push`, `gh stack view`) and do not run `gh stack sync`, `gh stack rebase` without `--upstack`, `gh stack modify`, `gh stack unstack`, or `gh stack merge`. `gh stack sync` fetches, fast-forwards trunk, rebases every layer, pushes, and can prune, so stack-wide syncing, restructuring, pruning, and merging happen from the main workspace by the stack owner.

## Adopt and merge

- Every PR in a GitHub stack is evaluated against the stack's base (normally `main`): required checks, reviews, and CI run as if each layer targeted `main`. Merging a layer requires every layer below it to pass too, and the stack must have linear history; run `gh stack rebase` (or **Rebase stack** on GitHub) when it does not.
- To adopt a standalone agent-created PR into a stack, verify its GitHub base and head, raw ancestry, and clean worktrees, then `gh stack link <existing-layers...> <pr>` (or `gh stack link <stack-number> <pr>` to append). `gh stack link` corrects mismatched bases. Merge only with explicit authority.
- An agent-produced stack does not merge until a fresh-context verification pass has checked it against written acceptance criteria from the request, plan, issue, ADR, or specification — quoted evidence with file and line, "unable to verify" acceptable, invented citations a hard failure. Green CI plus evidence-shaped output is not verification.
