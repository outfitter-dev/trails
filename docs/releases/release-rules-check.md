# Release Rules Check

Release rules make branch-local release intent explicit before a PR leaves draft. The check is deliberately narrow today: it evaluates publishable package content and the first public trail contract facts, then asks whether matching rules have positive intent.

## Surfaces

Use the built-in Trails operator surface:

```bash
trails release check --json
```

In this repo, CI and local scripts call the same trail through:

```bash
bun run changeset:check
```

That package script remains named `changeset:check` for compatibility with the existing workflow, but it now runs `bun apps/trails/bin/trails.ts release check`.

The release check is also exposed as the `release.check` trail, so agent-facing surfaces such as MCP can inspect the same report without a parallel script.

Release confidence smokes use the neighboring `release.smoke` trail:

```bash
trails release smoke --check packed-artifacts
trails release smoke --check wayfinder-dogfood
trails release smoke --check mcp-http
trails release smoke --check lock-roundtrip
trails release smoke --check all
trails release smoke --check published-app
```

In this repo, `bun run dogfood:packed`, `bun run wayfinder:dogfood`, `bun run mcp:http-smoke`, `bun run lock:roundtrip`, and `bun run smoke:published` remain package-script wrappers around those trail commands. The packed-artifact smoke also creates an app from the packed packages and runs its CLI, typecheck, tests and Warden. `published-app` does the same with the version on npm. It runs only after publication, so `all` leaves it out. The MCP-over-HTTP smoke serves the demo app through the fetch-shaped MCP handler, drives it with the official SDK client on the legacy and 2026-07-28 protocol eras, exercises the network credential posture (anonymous callers refused on protected trails, a verified bearer admitted), and probes the Host and Origin boundary with raw requests; CI's Governance job runs it. The Wayfinder smoke is intentionally semantic: it exercises saved operator and demo topo artifacts, resources, signals, errors, relation views, invalid grammar, and artifact provenance around rejected compiles.

## Facts

The current default rules inspect three fact families:

- `package-content`: changed shipping files inside non-private publishable `@ontrails/*` workspaces.
- `public-package-route`: a non-private publishable package present at the base ref but absent now. The release check requires an exact governed Regrade transition. Its single target must be a current publishable package; a classified transition is the explicit non-migratable reason for a truthful multi-owner fold.
- `public-trail-contract`: changed public trail additions/removals, visibility transitions, input schemas, output schemas, or surface exposure.

The public contract detector is intentionally source-static for this first slice. It reports trail id, changed aspect, source path, affected package, and base/current source hashes when available. Future release facts can graduate to Topography or Wayfinder graph diffs once baseline/current artifact handling is settled.

## Rules

`trails.config.ts` owns project policy:

```ts
import { defineConfig } from '@ontrails/config';
import { releaseConfigSchema } from '@ontrails/trails/release';
import { z } from 'zod';

export default defineConfig({
  schema: z.object({
    release: releaseConfigSchema,
  }),
});
```

The default config includes three error rules:

- `package-content-requires-intent`
- `public-package-route-requires-regrade`
- `public-trail-contract-requires-intent`

Rules are project policy, not branch paperwork. A branch satisfies package-content and public-trail-contract rules by carrying positive release intent. A public-package-route fact additionally requires the exact governed route and a branch-local changeset covering its surviving single target or one current classified owner; this keeps a package retirement from degrading into a module-not-found error plus prose. The transition registry is the Regrade owner, while `release.check` owns the before/after package-inventory verdict.

## Intent

A branch-local `.changeset/*.md` entry is the normal intent source. It says the branch changes user-visible package content and should flow into Changesets, package changelogs, and the next version plan.

`release:none` remains a compatibility no-release override. It is a claim, not the primitive. Use it only when the branch touches package files but does not ship user-visible package content, and record the reason in the PR, issue, or handoff. It never bypasses a public-package-route requirement: package retirement is user-visible even when no other package-content fact remains. A branch with both `release:none` and changed changeset files fails.

Each rule lists the intent sources that satisfy it in `intent`. The default package-content and public-trail-contract rules list `changeset` and `no-release-override`, so `release:none` satisfies them. A rule that lists only `changeset` is not satisfied by `release:none`: the branch needs a changeset for the facts that rule covers. When several enabled error rules cover the same fact, `release:none` counts only if every one of them lists `no-release-override`.

An active package changeset is also release intent. If a branch adds or modifies `.changeset/*.md` without any matching package-content, public-package-route, generated version release, or public trail contract fact, the check fails. Deleted changesets are ignored for this inverse guard so cleanup branches can remove mistaken release intent without adding package noise.

Generated stable version releases do not need a new changeset after consuming their release intent. Without a prerelease-state change, the check verifies each changed public package version against the base ref: a stable version increase, otherwise unchanged manifest content, and a changed changelog containing the new version heading. Missing base evidence or unrelated package content changes still require branch-local intent. Prerelease version releases retain their existing prerelease-state path.

The check also validates package names in every current Changesets-readable file, including files unchanged by the PR. Every frontmatter package name must exist in the discovered workspace inventory, or name the root package in a repository without workspace configuration; a failure names both the changeset file and the unknown package. This check includes private and unscoped workspace names and cannot be bypassed with `release:none`. README and hidden metadata files are excluded, as they are by Changesets. Retained v1 changeset directories are checked through their `changes.json` release rows, which the pinned Changesets reader still consumes.

Retained prerelease changesets are validated too: Changesets validates workspace package names before it filters consumed prerelease IDs. Valid consumed history stays untouched. When removing or renaming a package, remove its stale frontmatter rows through the existing retirement cleanup; do not hide them behind `.changeset/pre.json`. Deleted changesets have no remaining package references to validate.

When release-check discovery returns no workspaces, changeset-name validation uses the directly pinned `@manypkg/get-packages` reader to distinguish root-only repositories from pnpm, Bolt, and Lerna workspaces and collect their package names. This fallback only supplies names for changeset validation; release-fact discovery is unchanged. Malformed workspace configuration produces a package-inventory validation error instead of a root-package fallback.

The [TRL-1396](https://linear.app/outfitter/issue/TRL-1396/audit-manypkg-31-release-package-discovery-without-changing-release) audit retains the direct `1.1.3` pin. Candidate `3.1.0` uses ESM, declares Node >=20, and replaces the tool-name string with a `Tool` object; this caller consumes only `.packages`. Under Bun 1.4.2, the pin when the audit ran, Bun/npm/Yarn fixtures with their lock markers, pnpm, Lerna, and single-package fixtures preserve their package-name inventories. These probes do not establish a new runtime floor.

The candidate does not preserve the ownership contract in these disposable counterexamples:

| Fixture | Reader 1.1.3 | Candidate 3.1.0 |
| --- | --- | --- |
| Root manifest with `bolt.workspaces: ["packages/*"]` and a named child | `.packages` contains the child, excludes the root | `.packages` contains only the root |
| Root manifest with `workspaces: ["packages/*"]`, no matching children, and no package-manager lock marker | `.packages` is empty | `.packages` contains the root |

The fallback therefore accepts an invalid workspace-root changeset and rejects a valid Bolt child with the candidate. The adjacent pending-changeset tests preserve child acceptance, root exclusion, and empty-workspace behavior. Keep the current pin until a candidate preserves those contracts; the newer transitive reader used by Changesets does not qualify this direct dependency.

## Stacked Pull Requests

The GitHub workflow validates the PR file list for the current branch. In a GitHub stack (`gh stack`), that file list is branch-local because GitHub compares the branch against its immediate base PR or branch. Fix missing release intent on the owning branch, then restack upward. Do not hide lower-branch release gaps with a top-stack cleanup changeset.

Deleted files count as package changes, and a moved file counts at both its previous and its new path. When you pass `--changed-files`, include both.

To reproduce a hosted failure locally:

```bash
gh api --paginate repos/outfitter-dev/trails/pulls/<pr-number>/files --jq '.[] | .filename, (.previous_filename // empty)' > /tmp/trails-pr-files.txt
base=$(gh pr view <pr-number> --repo outfitter-dev/trails --json baseRefOid --jq .baseRefOid)
git fetch --no-tags --depth=1 origin "$base"
bun run changeset:check -- --changed-files /tmp/trails-pr-files.txt --base-ref "$base"
```

For ad hoc local branch checks without a PR file list:

```bash
bun run changeset:check
```

That fallback compares `origin/main...HEAD`. It is useful while developing, but the PR file-list path is the branch-local source of truth for stacked branches.

## Release Pack Coherence

`release.check` asks whether a branch has release intent. It does not prove the generated version plan can publish clean packages. The neighboring release-pack guard covers that packaging invariant:

```bash
bun run release-pack:check
```

The guard runs only when the branch is `changeset-release/main` or when changed files include package release metadata: `package.json`, workspace `package.json`, `CHANGELOG.md`, `.changeset/pre.json`, or `bun.lock`. Source-only branches skip the pack check.

This catches the stale lockfile class where Changesets bumps workspace package versions but `bun.lock` still carries older workspace metadata. In that state, `bun pm pack` can resolve `workspace:^` to the previous beta range even though the source `package.json` files are already on the new version. The failure is a release-pack coherence bug, not a general lockfile freshness rule.

`bun run version:packages` runs Changesets, then `bun run release-pack:check -- --lockfile-only --fix-lockfile`, `bun run plugin:metadata:record -- --sync`, and `bun run skillset:sync`. Generated release PRs and local release operators therefore use the same repair path before the PR is updated. The lock repair only rewrites existing `bun.lock.workspaces` version fields that already correspond to source workspace package paths; missing or contradictory lockfile entries still fail the check instead of being invented. The `--sync` step derives the canonical skill's framework version from `@ontrails/core` while preserving the independent plugin version. The record step adds pending `bump: none` evidence for the skill and its containing plugin, so `skillset change check` covers the framework-target-only update without requiring a plugin version bump. Skillset then renders the plugin and locks. These records remain pending for the next explicit [plugin release](./plugin-release.md); package version preparation does not apply or publish a plugin release.

CI exposes this as the **Release Pack** check on pull requests and runs the full `bun run publish:check` packaging validation. Local pre-push runs `bun run release-pack:check -- --lockfile-only` inside the tree-guard bracket, so human release branches catch stale `bun.lock` workspace metadata before push without running the pack dry-run while the hook is watching the working tree.

### What the publish commands check

`bun run publish:check` auto-discovers every non-private workspace, topo-sorts by `workspace:` dep edges, runs `bun pm pack --dry-run` per package (required because `npm pack` does not resolve `catalog:`), and asserts the packed `package.json` contains no unresolved `workspace:` or `catalog:` ranges. It also verifies first-party `workspace:` ranges pack to the current lockstep package versions, so generated release PRs cannot merge with stale `bun.lock` workspace metadata.

`bun run publish:registry-check` performs read-only registry/dist-tag probes before publication; missing packages are reported as first-time package candidates. After publishing, use `bun run publish:registry-check:published` to require every package and expected dist-tag to be present. `bun run publish:packages` preflights the complete selected package set before mutation, packs each package with Bun, and publishes the resolved tarball through npm using the explicit dist-tag from `.changeset/pre.json` (falling back to `latest` outside prerelease mode). Packages intentionally ship source `.ts` files while their `exports` map points at `src`; test files, `dist`, `.turbo`, and `*.tsbuildinfo` should stay out of the published tarballs.

## Review Rule

For local reviews, missing branch-local release intent for package content or a public trail contract fact is a P2 release-quality blocker. Identify the owning branch, add the changeset or explicit no-release reason there, restack, and rerun the check upward.

Log broader release ideas, such as imported schema tracing, error-taxonomy facts, permit facts, Warden joins, Wayfinder implications, or release targets, as follow-up P3s unless they expose a concrete user-visible release gap in the current branch.

## Generated Release PR Policy

The generated `changeset-release/main` PR uses a separate publish policy from branch-local `release.check`. Branch-local checks decide whether source PRs carry release facts. The generated release PR policy decides whether the already versioned package state can publish automatically, needs protected manual approval, intentionally publishes nothing, or must block.

Managed release PR labels:

| Family | Labels | Meaning |
| --- | --- | --- |
| Source evidence | `stack:boundary` | Applied to source PRs whose consumed changesets are complete enough for automatic publication. Trusted merge evidence may satisfy the same source-evidence requirement without the label: a GitHub stack membership or a Graphite merge-queue comment, plus required CI passed on the source PR merge/head SHA. Label standalone PRs explicitly. |
| Publish intent | `publish:auto`, `publish:manual`, `publish:none`, `publish:block` | Select automatic publish, protected manual publish, intentional no-publish, or hard block. |
| Channel intent | `channel:beta`, `channel:stable` | Declares the intended npm dist-tag family. `beta` maps to prerelease beta publication; `stable` maps to `latest`. |
| Release size | `release:patch`, `release:minor`, `release:major` | Declares the semver movement expected on the generated release PR. |

The approved initial `1.0.0` to `0.2.0` source reset is a one-time exception: it requires `channel:stable` and `publish:manual`, with no release-size label because the version decreases. Only the public Trails family's `latest` tag may move from `1.0.0-beta.N` to `0.2.0`; ordinary downgrades and other tag families remain blocked. See [ADR-0047](../adr/0047-stable-release-line-discipline.md#the-initial-version-reset-is-a-single-approved-transition).

`publish:none` is only for generated release PRs. It is distinct from branch-local `release:none` and requires an audit reason in the release PR body or comments because it intentionally leaves generated package-version state unpublished.

The release PR labeler fills missing publish/channel/release labels without overriding human-provided labels:

```bash
bun run publish:label-release-pr
```

After the labeler updates `changeset-release/main`, the Release workflow checks out that generated branch and validates it with `trails release check`, `release-pack:check --lockfile-only`, and `publish:check`. It also dispatches **Release Branch CI** on that branch. This fallback skips the PR-only **Changeset** and **Release Pack** jobs and does not replace the required **CI Gate**. The dispatch requires `actions: write` in addition to content and pull request permissions.

GitHub requires approval for `pull_request` workflows created by `GITHUB_TOKEN`. On the generated release PR, a maintainer with write access selects **Approve workflows to run** in the merge box. Confirm the PR-triggered **CI Gate** passes on the current revision before merging; a green **Release Branch CI** is not enough.

The policy gate emits machine-readable GitHub Actions outputs and chooses `auto`, `manual`, `none`, or `block`:

```bash
bun run publish:policy
```

`publish:auto` is available only for the expected generated release PR shape: `changeset-release/main` into `main`, generated package version and changelog diffs plus the canonical command's modified `bun.lock`, canonical Trails skill metadata, and its exact Skillset-generated outputs and locks, CI proof green, coherent registry/dist-tag state, no unknown or conflicting managed labels, and source evidence on every source PR that introduced a consumed changeset. The generated-file policy checks exact paths and statuses under the existing bot and PR provenance gates. For Skillset ledger refreshes and newly generated no-bump reasons, it also replays the pinned metadata step from the release commit’s parent and compares the resulting skill source and evidence. A missing or mismatched replay, other plugin files, and changes to existing reason files still require manual review. Source evidence can come from an explicit `stack:boundary` label, or from trusted merge evidence on a merged source PR where the required GitHub Actions checks passed on the source PR merge/head SHA and either:

- **GitHub stack:** the source PR's REST resource (read with `X-GitHub-Api-Version: 2026-03-10`) carries a `stack` object with a stack number, as PRs merged through `gh stack merge` or a stack merge on GitHub do. Required CI may pass on the source PR's head SHA, which is checked first because a squash-merged stack's new `main` commit usually has CI still pending when the release PR is labeled, or on its merge SHA. The release PR records it as `GitHub stack #N and required CI passed on <sha>`.
- **Graphite merge queue (legacy):** a `graphite-app[bot]` comment says the source PR was merged by the Graphite merge queue. Graphite is retired as the repo's stack tool; this path stays so releases spanning older Graphite merges keep their evidence.

Standalone PRs, which have a `null` or absent `stack`, still need the `stack:boundary` label. Trust enrichment fails closed: an unreadable PR, comment, or check-run response, an unrecognized `stack` shape, or GitHub no longer reporting `stack` after merge leaves the PR without evidence and routes the release to `publish:manual`. Missing source PR evidence routes to `publish:manual`; contradictory labels, unknown managed labels, registry contradictions, or `publish:block` block the workflow.

CI proof is gathered only when a generated release PR requests `publish:auto`. Manual, no-label, `publish:none`, and blocked paths do not wait on CI checks before routing to their decision. When auto proof is needed, the policy first reuses the generated release PR head checks if the current release commit and PR head commit resolve to the same Git tree. If that proof cannot be established, it falls back to exact-SHA checks on the current commit. Both paths read the required GitHub Actions checks (`Build`, `Lint & Format`, `Dead Code`, `Typecheck`, `Test`, and `Governance`). Duplicate pending checks do not mask an already-completed success for the same required check, but any completed failure still blocks automation. The Release workflow polls every 10 seconds for up to 30 minutes, because a release can reach `main` before its checks finish. If they are still pending at the deadline, the release goes to manual approval.

The policy log separates three facts:

- **Publish authorization:** whether labels and generated-release evidence permit `auto`, require `manual`, select `none`, or `block`.
- **Package readiness:** whether registry state already matches the generated package version and dist-tag.
- **Publish necessity:** whether npm publication still needs to run after authorization.

`publish:manual` never publishes from the push event that merges the generated release PR. After the generated PR is merged and the Release workflow policy resolves to `manual`, an operator must dispatch the Release workflow from `main` with `publish=true`. Protected npm environment approval may add another gate, but the workflow does not rely on environment protection as the only manual-publish guard.

Publication policy selects the commit that introduced the current package version, even when later repository-only commits have advanced `main`, so it reads the generated version PR's labels. npm jobs check out the immutable workflow commit on `main` and retain GitHub's source SHA for OIDC provenance. Before publication, a Git diff guard requires `apps`, `adapters`, `packages`, and `bun.lock` to be unchanged from the prepared release commit. Later repository-only fixes can advance the workflow without changing package sources. Both npm jobs pass the policy-approved dist-tag explicitly to publication and registry verification, so later changes to `.changeset/pre.json` cannot redirect a prerelease to `latest`. Release intent, registry checks, and protected npm environments still apply.

### Publish GitHub Release Archives

The Release workflow builds and checksums all four CLI archives from the prepared release commit. On protected `main`, a release that passes the automatic policy and its GitHub CI proof publishes those exact archives after automatic npm publication succeeds or the policy confirms npm is already complete. It does not ask for a separate archive approval. The **Stage and checksum GitHub archives** summary records the source commit, artifact, and checksums.

If the policy routes to manual approval, open that summary and paste the exact comment into **Review deployments** for `npm`. One review covers the archives and any manual npm publication in that run. If npm is already complete, the workflow asks for approval in a job with no npm publishing permissions. An empty comment, a review for another artifact, or an unprotected environment cannot authorize the manual upload. Keep the `npm` environment restricted to `main`, with individually named required reviewers and no environment secrets. The archive publisher does not use an npm environment or request an npm OIDC token.

This gate controls publication to GitHub Releases; staged Actions artifacts in this public repository are not private.

If archive staging or publication fails, choose **Re-run all jobs** or start a new eligible Release run. Do not use **Re-run failed jobs** to retry the archive upload. The retry reevaluates release policy and stages a fresh artifact; the manual path needs a new review even when the tag and checksums match. The publisher verifies the manifest and archive bytes, then checks the stored draft's complete asset list and digests before making it public. It never replaces assets on a published release. For a Homebrew-only retry after the release is public, follow the [Homebrew handoff runbook](stable-cutover.md#homebrew-handoff-recovery-boundary).

## Warden And Wayfinder

`trails release check` owns branch-local release-rule evaluation. It reads the GitHub or local changed-file list, release config, Changesets intent, and first source-static public trail contract facts. Warden should not duplicate PR file-list logic or own stack and GitHub comparison state.

Current recommendation:

- **No Warden error rule yet.** Release-rule gaps already fail in CI through `release.check`, and Warden does not have the branch-local PR metadata needed to evaluate the same fact without a parallel adapter.
- **Advisory Warden is a later option.** A future advisory rule may report repo-local release hygiene that Warden can answer from source, topo, or owner data alone, such as a missing release config, stale generated release guide output, or package docs that contradict declared release rules. It should cite `release.check` as the rule owner instead of reimplementing the check.
- **Wayfinder is useful evidence now, not a required substrate.** Use `trails wayfind <id> --impact`, `trails wayfind <id>`, and `trails wayfind <id> --contract` during review when a release fact needs graph context. Do not make the first release check depend on Wayfinder artifacts.
- **Rule joins are deferred.** Future `wayfind.implications` can join graph facts with named Warden diagnostics, release-check output, or Distribution-Ready Done checklist facts. That query must cite those sources rather than hand-roll release advice.

## Fixture Coverage

Focused tests avoid compiling a full repo app:

- `apps/trails/src/__tests__/release-contract-facts.test.ts` models public and internal trail source snapshots directly.
- `apps/trails/src/__tests__/release-check.test.ts` keeps package-file coverage and contract-aware rule coverage.
- `apps/trails/src/__tests__/release-check-trail.test.ts` proves the `release.check` trail, `trails release check --json`, config loading, and non-zero failure exit behavior.
- `apps/trails/src/__tests__/release-pack-coherence.test.ts` proves the changed-file predicate that decides when the local/CI release-pack guard runs, plus the local `bun.lock` workspace metadata comparison.

## Lock round-trip isolation

`bun run lock:roundtrip` calls `trails release smoke --check lock-roundtrip`. It discovers committed lock paths, copies current working files into a temporary workspace, and runs the existing compile and validate commands there with a separate cold state home for each lock. The compiled bytes must match the copied input lock exactly. A failure names the command to run in the original checkout to refresh the lock.

The copy includes dirty and untracked source and configuration; it does not check out an older Git revision. Workspace dependency links resolve within the copy, while Bun's installed `.bun` dependency store remains shared. Git metadata, fresh-import mirrors (`.trails-tmp`), Turbo scratch (`.turbo`), agent notes (`.agents/notes`), sibling agent checkouts (`.claude/worktrees` and `.worktrees`), and unrelated `.tmp-tests` fixtures are excluded so their concurrent cleanup cannot disrupt copying. Tracked files are preserved even inside those disposable paths. An explicitly selected lock fixture is retained, as are compiled `dist` inputs. Missing authored source fails the copy/check rather than being silently skipped. Source symlinks are materialized in the copy; dependency symlinks retain their installed targets. Keep installed dependencies stable during checks.

This isolates generated output, not concurrent input changes. Keep tree-guard around pre-push checks: it detects real edits while files are copied or checks run. A concurrent edit may invalidate the check, but cleanup removes only temporary files and never restores caller lock bytes. The smoke processes locks sequentially and may overlap the guarded checks without generating lock writes in the caller checkout.

The overlap incident came from compile writing live `trails.lock` files followed by unconditional byte restoration. Even writing identical bytes triggers filesystem watchers, so the guard correctly rejected the run although the final Git status was clean. Avoiding the writes fixes that conflict without weakening the guard.

The workspace copier uses explicit byte reads and writes for files. On macOS, the tested Bun `fs.cp` path emitted source watcher events for a 256 KiB file despite unchanged bytes; explicit byte I/O avoids that additional conflict.
