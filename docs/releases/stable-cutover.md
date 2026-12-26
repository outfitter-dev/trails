# Stable Cutover Runbook

This runbook is the operator checklist for publishing normal Trails releases on `latest`. It was written for the first one, `0.2.0`, which left the beta prerelease line; sections about that transition are marked as completed records.

It is governed by [ADR-0047: Stable Release Line Discipline](../adr/0047-stable-release-line-discipline.md). Public `@ontrails/*` packages stay lockstep through 0.x and the eventual 1.x line. Changesets computes versions and changelogs, Bun packs and validates package tarballs, npm publishes them through the repo-owned flow, generated apps must install from the public registry, and partial publishes are handled as release incidents.

`stable` describes the distribution channel, without a prerelease suffix. The API remains pre-1.0: patches preserve compatibility, while minor releases may require consumer migrations. The release owner must separately approve 1.0.

Do not run this from an in-progress feature stack. The versioning PR and the publish step are separate operations.

## Release Boundaries

There are two distinct phases:

| Phase | What happens | Where |
| --- | --- | --- |
| Version PR | Prepare the approved package versions/changelogs, review the diff, and merge. | A normal single branch and draft PR (not stacked) |
| Publish | Publish already-merged package contents and verify registry/dist-tag state. | Clean `main` after the version PR merges |

Never publish from an unmerged version PR. Never use `changeset publish`, a direct `npm publish`, or ad hoc package publication for the normal stable cutover.

Generated release PRs are policy-gated by labels. Source PRs that introduced consumed changesets need source evidence before the stable version PR is expected to reach `publish:auto`: a `stack:boundary` label, or trusted merge evidence from GitHub stack membership or the legacy Graphite merge queue plus required CI passed on the source PR head or merge SHA (see [Release Rules Check](./release-rules-check.md)). Missing source evidence requires the manual publication path: an explicit workflow dispatch with `publish=true`, followed by approval in the protected `npm` environment. Unknown/conflicting managed labels, registry contradictions, or `publish:block` stop the workflow. `publish:none` is only for generated release PRs and requires an audit reason in the release PR body or comments.

## Approved initial 0.x transition

This one-time transition is complete: `0.2.0` and later 0.x releases are on npm. The section records how it was done and is not a step in a new release, except that the Homebrew `version_scheme 1` rule still applies.

The September 2026 decision supersedes the prepared but unpublished `1.0.0` source release and the generated `1.0.1` proposal. The reviewed version PR targets `0.2.0`, the next minor after the pre-beta `0.1.0` source baseline; it consumes the pending correction changesets and regenerates the scaffold pins, plugin framework metadata, and lockfiles. Existing beta changelog entries and published versions remain historical evidence.

This transition must use `channel:stable` and `publish:manual`. It is a descending version reset, so it carries no `release:patch`, `release:minor`, or `release:major` label. Registry preflight recognizes only the public Trails family's initial `latest` move from `1.0.0-beta.N` to `0.2.0`. Other descending tags remain blockers, and a matching tag without exact-version proof still fails the post-publication check.

The manual version branch is `trl-1347-retarget-the-prepared-trails-package-family-to-010`. Publication discovery recognizes it only after it targets `main`, with the labels above and the exact `1.0.0` to `0.2.0` transition. Dispatch the manual Release workflow while the merged version commit remains at the head of `main`, after that commit's CI passes. Hold subsequent merges until publication and registry verification finish: discovery uses the current commit and its predecessor, and later changesets can restart version preparation.

The generated Homebrew formula uses `version_scheme 1` so `brew upgrade trails` recognizes `0.2.0` as an upgrade from the old beta line. Keep that scheme on future releases; removing it would make already-installed versions sort ahead again. This is Homebrew's supported [version scheme change](https://docs.brew.sh/Formula-Cookbook#version-scheme-changes), and the formula generator owns it.

The prerelease exit already happened in source. Do not run `changeset pre exit` again, merge the obsolete `1.0.1` proposal, or run ordinary version generation over the unpublished `1.0.0` baseline. Use the reviewed 0.2.0 version PR and its recorded generation evidence. The general version-PR procedure below describes an increasing release or a future prerelease exit.

After publication, use the [consumer migration guide](./migrate-to-0x.md) to preview and apply the disposable manifest bridge. Existing beta ranges cannot resolve downward to `0.2.0`; update their declared sources and let Bun regenerate its lockfile. Release completion requires fresh consumer installation proof against npm, after all 23 packages resolve at the new version.

## Preconditions

Before creating the version PR:

1. All release blockers are merged or have explicit accepted
   exceptions.
2. `main` is current and green in CI.
3. No old release-blocking stack is still open underneath the stable branch.
4. Pending force audit events are resolved before the version PR leaves draft:

   ```bash
   bun apps/trails/bin/trails.ts compile --root-dir . --app trails --permit '{"id":"stable-cutover","scopes":["topo:write"]}'
   bun apps/trails/bin/trails.ts diff --forces --root-dir apps/trails --module ./src/app.ts
   bun apps/trails/bin/trails.ts doctor --root-dir apps/trails --module ./src/app.ts
   bun apps/trails/bin/trails.ts warden --pre-push --depth all --lock skip --root-dir . --app trails
   ```

   Compile writes the selected app's `trails.lock`, so it requires an inline
   permit with the `topo:write` scope. From this configured workspace root,
   `--app trails` selects `apps/trails`, enforces the configured topo-name
   binding, and never writes an aggregate root lock. The remaining topo commands
   still point at the Trails app root with `--root-dir apps/trails --module
   ./src/app.ts`; passing a repo-root module path such as
   `apps/trails/src/app.ts` does not exercise the CLI's fresh app-loading path.
   Warden derives the app catalog from root `workspace.apps` and narrows
   topo-aware checks with `--app trails`. `trails diff --forces` compares
   against the saved
   `apps/trails/trails.lock`, so run `trails compile` first; without a
   saved TopoGraph the diff fails with `NotFoundError` before any force evidence
   can be collected. The diff and doctor output are the saved force-audit
   evidence for the release gate.
   `pending-force` is a topo-aware rule, so the Warden run must reach `topo` or
   `all` depth to surface live topo-derived force warnings. The bare `--pre-push`
   preset resolves Warden at `project` depth and never runs topo resolution, so
   `--depth all` is required here for the Warden cross-check. Use `--lock skip`
   so Warden checks the live app topology without turning saved force annotations
   into a drift blocker. A clean Warden run is not a substitute for the saved
   `apps/trails/trails.lock` evidence above. The default
   is zero pending force events. If a force event must remain for the stable
   version PR, the PR body must name the exception owner, forced entity, reason,
   and planned resolution before review starts. Warden `pending-force` output is
   a release-review warning, not an automatic exception.

   `trails compile --app trails` writes the committed
   `apps/trails/trails.lock`. Review any diff and keep the artifact aligned;
   never replace it with a repository-root aggregate lock.

5. The stable release doctrine ADR exists and is accepted.
6. Registry posture is known for every non-private public `@ontrails/*`
   workspace:

   ```bash
   bun run publish:registry-check
   ```

   This is the pre-publish readiness probe. It proves the registry is reachable
   and the expected dist-tag is not ahead of the repo target. It can pass while
   the tag still points at the previous published version, and first-time public
   packages can be reported as first-time package candidates. After publishing,
   use `bun run publish:registry-check:published` to require every package to
   expose exact-version metadata or equivalent consumer package-fetch proof and
   every dist-tag to match the repo target.

7. The local package tarballs are clean:

   ```bash
   bun run publish:check
   ```

8. The Changesets release plan computes:

   ```bash
   bunx changeset status --verbose
   ```

9. Scaffolded project dependency pins are ready for the target package line:

   ```bash
   bun run scaffold-versions:check
   ```

   Generated apps must emit exact `@ontrails/*` pins for the current
   `@ontrails/trails` package version, not caret prerelease ranges. The stable
   version PR should update that package version through Changesets before the
   post-version scaffold inspection below.

10. No generated local SQLite artifacts are staged:

    ```bash
    git status --short -- .trails .trails-tmp
    git status --short -- .trails/state .trails/cache '.trails/trails.db*'
    ```

    Current `trails.db` state lives in the per-user Trails state store and
    cannot be staged from the repo. Treat `.trails/state`, `.trails/cache`, or
    `.trails/trails.db*` as legacy repo-local residue; clean it with
    `trails dev reset --yes` before release.

11. The ADR and docs checks pass:

    ```bash
    bun scripts/adr.ts map
    bun scripts/adr.ts check
    bun run ropes:check
    ```

If any precondition fails, stop and fix that issue in its own branch before starting the stable version PR.

## Version PR

Start from clean, synced `main`:

```bash
git fetch origin main
git switch main
git merge --ff-only origin/main
git status --short --branch
```

Create a dedicated branch:

```bash
git switch -c chore/release/version-packages
```

Run the pre-version checks:

```bash
bun scripts/adr.ts map
bun scripts/adr.ts check
bun apps/trails/bin/trails.ts compile --root-dir . --app trails --permit '{"id":"stable-cutover","scopes":["topo:write"]}'
bun apps/trails/bin/trails.ts diff --forces --root-dir apps/trails --module ./src/app.ts
bun apps/trails/bin/trails.ts doctor --root-dir apps/trails --module ./src/app.ts
bun apps/trails/bin/trails.ts warden --pre-push --depth all --lock skip --root-dir . --app trails
bun apps/trails/bin/trails.ts release smoke --check wayfinder-dogfood
bun run check
bun run build
bun run publish:check
bun run publish:registry-check
bunx changeset status --verbose
```

`trails compile --app trails` writes the committed `apps/trails/trails.lock`. Review any diff and keep the artifact aligned; never remove it as temporary evidence or replace it with a repository-root aggregate lock.

Run a registry-backed generated-app smoke before changing versions. This proves the currently published package set and the generator still agree:

```bash
tmp=$(mktemp -d /tmp/trails-preversion-smoke.XXXXXX)
cache=$(mktemp -d /tmp/bun-cache-preversion.XXXXXX)

bun apps/trails/bin/trails.ts create docs-smoke \
  --dir "$tmp" \
  --surfaces cli mcp http \
  --verify \
  --output json \
  --permit '{"id":"stable-cutover-smoke","scopes":["project:write","entity:write"]}'

(
  cd "$tmp/docs-smoke"
  BUN_INSTALL_CACHE_DIR="$cache" bun install
  bun run typecheck
  bun test
)
```

Exit prerelease mode only when `.changeset/pre.json` records an active prerelease, then compute the next normal versions:

```bash
# Only for an active prerelease exit; skip on the normal 0.x line.
bunx changeset pre exit
bun run version:packages
bun run scaffold-versions:sync
```

Review the generated diff before committing:

```bash
git diff -- .changeset package.json bun.lock packages adapters apps docs plugin
```

Expected outcomes:

- `.changeset/pre.json` leaves prerelease mode or is removed/rewritten by
  Changesets according to its stable-exit behavior.
- All public non-private `@ontrails/*` packages land on the same stable
  version.
- The Trails skill's `metadata.trails.version` matches `@ontrails/core`;
  the independent plugin version remains unchanged.
- The scaffold-version helper has rewritten generated dependency versions and
  verified generated `@ontrails/*` pins match that stable version exactly.
- Internal package ranges pack without unresolved `workspace:` or `catalog:`
  ranges.
- Changelogs and release notes stop describing the release as beta.
- Generated app dependency ranges point at exact intended stable package
  versions.
  The post-publish smoke below proves those stable ranges are installable from
  the registry after publication.

Run the full version-PR gate:

```bash
bun scripts/adr.ts map
bun scripts/adr.ts check
bun run typecheck
bun run test
bun run lint
bun run lint:ast-grep
bun run build
bun run ropes:check
bun run check
bun run publish:check
bun run publish:registry-check
bun run dogfood:packed
git diff --check
```

`bun run dogfood:packed` packs every public package at the new version and installs the tarballs. It then creates an app outside the monorepo with the packed CLI, installs that app from the same tarballs, and runs its `hello --name`, typecheck, tests and Warden. A neighboring repository with a known Warden error sits next to the app, so the check fails if Warden reads past the app's root. The release workflow runs the same command when it prepares the version PR. Copy its JSON result into the PR body: it lists the package source, the version, and each command that passed. The check removes its temporary directory when it passes, and prints the path when it fails.

Generate a fresh app outside the monorepo and inspect its package ranges:

```bash
tmp=$(mktemp -d /tmp/trails-stable-smoke.XXXXXX)

bun apps/trails/bin/trails.ts create docs-smoke \
  --dir "$tmp" \
  --surfaces cli mcp http \
  --verify \
  --output json \
  --permit '{"id":"stable-cutover-smoke","scopes":["project:write","entity:write"]}'
```

Do not run the install-backed registry smoke on the version PR branch after `bun run version:packages`. At that point generated apps request the intended stable range, but the stable packages are not on the public registry until the version PR merges and the publish step completes.

Capture the generated `package.json` dependency ranges in the PR body. Remove the temp project after recording the evidence.

Commit and submit:

```bash
git branch --show-current
git add -A
git commit -m "chore(release): version packages"
git push -u origin chore/release/version-packages
gh pr create --draft --base main --fill
```

Keep the PR draft until CI is green and review is complete. The PR body should include:

- link to ADR-0047;
- the intended stable version;
- intended generated release PR labels, including `channel:stable`, release
  size, and whether publication should be `publish:auto` or `publish:manual`;
- source evidence for source PRs that introduced consumed changesets: a
  `stack:boundary` label, or GitHub stack membership or Graphite merge-queue
  proof with required CI passed, or an explicit reason the release should use the protected manual publish
  path;
- `bunx changeset status --verbose` summary;
- `bun run publish:check` result;
- `bun run publish:registry-check` result;
- `bun run dogfood:packed` JSON result;
- pending-force gate evidence from `trails diff --forces`, `trails doctor`,
  and Warden `pending-force` status, or a named exception with owner, forced
  entity, reason, and planned resolution;
- pre-version fresh-start generated-app smoke evidence;
- generated stable dependency range evidence from the post-version scaffold;
- a statement that no publish command was run from the PR branch.

## Publish After Merge

Only publish after the version PR has merged.

The normal publication path is the GitHub release workflow after the generated version PR merges. `publish:auto` uses the `npm-auto` environment when release evidence is complete. `publish:manual` requires an explicit Release workflow dispatch on `main` with `publish=true` before the protected `npm` environment approval applies; merging the version PR does not start that manual publish job. Both jobs publish through npm trusted publishing and produce the repository deployment record.

When merge authority excludes publication and tags, verify the live policy reports `decision=manual` and `should_publish=true`, with the intended stable versions unpublished and the intended Git tag and GitHub release absent. The manual label alone does not hold back release assets or GitHub release creation when the registry already matches the release: those jobs may run with `should_publish=false`. Stop for a scoped authority decision if the registry is already complete or contradicts the intended unpublished state.

After the GitHub release assets are published and validated, the release workflow calls **Publish Homebrew** for that exact tag. The handoff also runs after a successful recovery release when npm publication jobs were intentionally skipped. It requires the GitHub release job to succeed and the run to remain uncancelled. That workflow validates the already published tag and its complete checksum-backed asset set before it checks out `outfitter-dev/homebrew-tap`. It then opens or updates a reviewable tap PR.

Keep the tap PR open and in draft while it is reviewed. Do not mark it ready or merge it through GitHub. The tap's formula landing policy rejects a formula PR that leaves draft. After every required Homebrew job passes at the exact PR head, dispatch the tap's **brew pr-pull** workflow from `main` with the PR number and tested head SHA. That workflow rechecks the draft state and exact-head job conclusions before Homebrew setup, then owns the landing operation: it downloads the reviewed bottle artifacts, updates the formula with bottle metadata, publishes and attests the bottles, and pushes the resulting commit to tap `main`.

Use clean, synced `main` for final read-only verification:

```bash
git fetch origin main
git switch main
git merge --ff-only origin/main
git status --short --branch
```

Confirm `main` contains the merged version commit and CI is green.

Run final local pre-publish checks:

```bash
bun run publish:check
bun run publish:registry-check
```

`publish:registry-check` is the readiness check before mutation. It should make registry drift visible, but it does not require the target version to be published yet. The strict equality check is the post-publish gate below.

The publish script discovers non-private workspaces, topo-sorts by workspace dependency edges, packs and validates each workspace with Bun, publishes the tarball with npm, and uses `latest` outside Changesets prerelease mode. GitHub Actions passes `--trusted-publishing`, which requires an OIDC-capable npm CLI and the package's configured trusted publisher.

Use `bun run publish:packages` locally only for explicit bootstrap or incident recovery. Do not replace it with a direct `npm publish`. Do not run `changeset publish`.

### First-Time Package Bootstrap

npm requires the package to exist before its trusted publisher can be configured. Bootstrap only the new package with authenticated local tooling, then enroll and verify its trusted publisher before retrying the GitHub release:

```bash
bun run publish:packages -- --only @ontrails/<package> --tag latest
npx npm@11.18.0 trust github @ontrails/<package> \
  --file release.yml \
  --repo outfitter-dev/trails \
  --allow-publish \
  --yes
npx npm@11.18.0 trust list @ontrails/<package>
```

The trusted-publisher record deliberately omits a GitHub environment because npm permits only one trusted publisher per package while Trails supports both the protected `npm` job and the evidence-gated `npm-auto` job. Both GitHub environments are independently restricted to `main`.

## Post-Publish Verification

After publish, require every public package to have consumer-facing proof and every expected dist-tag to match:

```bash
bun run publish:registry-check:published
```

Package access and dist-tag visibility are not sufficient. The strict check requires exact-version metadata or an equivalent consumer package fetch before it reports a package complete.

After publication, the check waits up to twenty minutes for missing packages, missing exact-version proof, or lagging dist-tags. During the 0.4.1 release, one package remained invisible more than ten minutes after verification began. Read-only probes back off from 5 seconds to a 30-second cap, and confirmed packages keep their proof without being probed again. The deadline includes npm subprocess time. Pre-publish readiness remains a single pass.

A newer dist-tag or an inaccessible registry fails immediately because it is not evidence of propagation lag. A timeout reports the remaining observations as a post-publish verification failure; it does not retry publication or establish that publication failed. Inspect those observations before choosing recovery.

Spot-check representative packages directly when debugging:

```bash
npm view @ontrails/core version --json
npm view @ontrails/core dist-tags --json
npm view @ontrails/commander version --json
npm view @ontrails/commander dist-tags --json
```

Next, run the generated-app check against npm from the released commit:

```bash
bun run smoke:published
```

It installs that commit's Trails version from npm with an empty cache, creates an app with the installed CLI, and runs the same steps as `bun run dogfood:packed`. It fails when any installed `@ontrails/*` package has another version, so run it only after the registry check above passes. It is not part of `trails release smoke --check all`, which must also pass before publication.

Then rerun the fresh generated-app smoke from a clean cache so the proof comes from the registry, not local workspace links:

```bash
tmp=$(mktemp -d /tmp/trails-stable-smoke.XXXXXX)
cache=$(mktemp -d /tmp/bun-cache-stable.XXXXXX)

bun apps/trails/bin/trails.ts create docs-smoke \
  --dir "$tmp" \
  --surfaces cli mcp http \
  --verify \
  --output json \
  --permit '{"id":"stable-cutover-smoke","scopes":["project:write","entity:write"]}'

(
  cd "$tmp/docs-smoke"
  BUN_INSTALL_CACHE_DIR="$cache" bun install
  bun run typecheck
  bun test
)
```

Record:

- generated `@ontrails/*` dependency ranges;
- selected `@ontrails/*` versions in `bun.lock`;
- `bun run typecheck` result;
- `bun test` result;
- `bun run smoke:published` JSON result;
- final registry/dist-tag check result.

### Active Install-Pin Finding

After every stable publication, the release packet must include an active install-pin finding. Record the observation time, each package's published `latest` version, the active guide pins, and a pass or drift result. A workspace version or merged version PR is not evidence that npm has published it; do not advance guide pins to an unpublished target.

On December 13, 2026, all 30 public Trails packages resolved to `0.9.0` on npm's `latest` tag. A new app with CLI, MCP, and HTTP surfaces installed from an empty cache, passed typechecking, and passed all eight tests. The manual setup also passed typechecking and tests. See [TRL-1645](https://linear.app/outfitter/issue/TRL-1645/complete-the-trails-090-stable-release) for the results and [TRL-1609](https://linear.app/outfitter/issue/TRL-1609/ship-trails-041-to-npm-github-and-homebrew) for the December 3 verification.

Probe the package names actually used by the active examples independently:

```bash
for pkg in trails core cli commander testing mcp http hono warden \
  config permits store drizzle observability logtape pino topography; do
  npm view "@ontrails/$pkg@latest" name version --json
done
```

Compare those results with every active scaffold, manual, CLI, MCP, HTTP, testing, and Warden install example in:

- `README.md`, [Getting Started](../start/getting-started.md#installation), `docs/surfaces/`, and [Warden](../guides/warden.md);
- `packages/*/README.md`, including [CLI package installation](../../packages/cli/README.md#installation);
- `adapters/*/README.md` and `apps/*/README.md`, including the [CLI scaffold guide](../../apps/trails/README.md);
- `examples/*/README.md` when they provide installation commands;
- canonical `.skillset/plugins/trails/` guidance, with generated copies verified by the Skillset checks below.

Verify GitHub action tags separately from npm versions; if they intentionally differ, pin `warden-version` explicitly. Do not rewrite historical release, ADR, migration, or scaffold-repair evidence.

Any stale active pin is a required release-packet drift finding: name the file, package, documented version, published version, owner, and corrective issue or PR. Keep release completion open until the pins are refreshed and proven in a disposable registry consumer, or the release owner records an explicit exception with a follow-up owner. For example, a newly published patch with unchanged guide pins must produce this finding; an unpublished version PR must not be reported as a published-guide mismatch. This is a required checklist finding, not an automated check.

Refresh canonical sources and run `bun run skillset:sync`, `bun run docs:links`, `bun run docs:snippets`, and `bun run skillset:check`. Record fresh scaffold and manual CLI/MCP/HTTP install proof from npm, including resolved versions, typecheck, and tests. Include new package names in the probes when examples change; never infer one package's registry version from another's.

## Historical Beta Tag Retirement

The `beta` tag has been removed from every public package, so this section is a record of the procedure, not a step in a new release. Until its removal, the old tag still selected `1.0.0-beta.50` instead of the stable release. [ADR-0047](../adr/0047-stable-release-line-discipline.md#retire-an-inactive-prerelease-tag) authorized a one-time retirement of that inactive tag, subject to a separate release-owner decision. This is a registry operation after merge, not part of a source PR or normal package publication.

On clean `main`, first run `bun run publish:registry-check:published` to verify the complete public family on `latest`. Capture its package inventory and the full `npm view <package> dist-tags --json` output for every public package. Confirm that each `latest` tag points at the expected stable version and each `beta` tag still points at the historical beta version. Stop if any package differs; a new beta channel or an incomplete stable release needs its own decision.

With explicit release-owner authorization for the recorded package set, remove the tag one package at a time and read it back before proceeding:

```bash
pkg='@ontrails/core' # Replace with each package in the verified inventory.
npm dist-tag rm "$pkg" beta
npm view "$pkg" dist-tags --json
```

The readback must show `beta` absent and `latest` unchanged. Repeat for every public package, then capture the full family readback. `npm view @ontrails/trails@beta version` should fail after the CLI package's tag is gone; an exact `@ontrails/trails@1.0.0-beta.50` lookup should still resolve. If any removal or readback fails, stop and record which packages changed before choosing recovery. Do not leave a partial family state as complete. [npm's dist-tag command](https://docs.npmjs.com/cli/v11/commands/npm-dist-tag/) removes a tag without unpublishing the referenced version.

## Partial-Publish Recovery

If `bun run publish:packages` fails after publishing one or more packages, stop immediately. A retry is safe after investigating the failure: the command queries each exact package version and skips versions already present in npm.

Create a release incident note with:

- exact command;
- failure output;
- intended version and dist-tag;
- packages already published at that version;
- package that failed;
- package that should publish next;
- selected resume set.

Verify already-published packages before retrying:

```bash
bun run publish:registry-check:published
```

If that check fails because the release is incomplete, use targeted read-only registry probes for the packages already reported as published. Do not mutate dist-tags to hide an incomplete release.

Resume with an explicit package set when narrowing the incident is useful:

```bash
bun run publish:packages -- --only @ontrails/package-a,@ontrails/package-b
```

Rerun the full post-publish verification after the resume completes.

## Stable Release Completion

The stable release is complete only when:

- the version PR has merged;
- `bun run publish:packages` completed or a documented partial-publish resume
  completed;
- `bun run publish:registry-check:published` passes;
- the [active install-pin finding](#active-install-pin-finding) records per-package registry evidence and fresh consumer proof, with drift corrected or an explicit release-owner exception;
- fresh generated-app install, typecheck, and tests pass from a clean cache;
- release notes and package changelogs reflect the stable release;
- the Homebrew tap PR has been reviewed and the tap's **brew pr-pull** workflow has landed it and published its bottles, and a clean `brew install outfitter-dev/tap/trails` or `brew upgrade trails` followed by `trails --version` reports the released version;
- no generated `.trails` or `.trails-tmp` runtime state is staged;
- the release issue or project update links to the final evidence.

### Homebrew Handoff Recovery Boundary

Treat GitHub release assets, checksums, and the generated tap formula as one handoff. Do not hand-edit a release asset or `Formula/trails.rb` to recover a failed handoff. If the tag is already published, first validate that every expected platform archive and the checksum manifest are present and correct; then rerun **Publish Homebrew** for that existing tag so the formula and tap PR are regenerated from reviewed release evidence. If asset validation fails, repair the release incident before rerunning the Homebrew workflow.

If a formula PR was merged through GitHub before **brew pr-pull** ran, do not revert the formula or rerun the ordinary open-PR path. Treat it as a tap publication incident. Use the tap workflow's opt-in `merged_pr_recovery` mode only after its exact head, base, merge topology, ancestry, dispatch SHA, and formula equality guards pass. Recovery preserves the reviewed formula and uses Homebrew's no-cherry-pick path to create the missing bottle commit without rewriting tap history.
