# Skillset Plugin Release Runbook

This runbook covers both canonical plugin sources: adopter guidance at `.skillset/plugins/trails` and contributor guidance at `.skillset/plugins/trails-dev`. Skillset renders their Claude bundles under `plugin/` and `plugin-dev/`, their portable packages under `plugins/`, and the local marketplace manifest at `.claude-plugin/marketplace.json`. This path is separate from framework package publication in [Stable Cutover Runbook](./stable-cutover.md).

For the [0.9.0 framework release](https://github.com/outfitter-dev/trails/releases/tag/v0.9.0), the [repository catalog](../../.claude-plugin/marketplace.json) records `trails` 0.4.2 and `trails-dev` 0.1.1. Their source configs retain compatibility baselines of 0.3.4 and 0.1.0 respectively. The bundled `trails` skill targets framework 0.9.0 through `metadata.trails`. The repository release leaves the external marketplace and global installs unchanged. Verify each separately before reporting its version.

## Version Authority

Skillset release and change state owns the current plugin version. The `skillset.version` field in each plugin config is a compatibility baseline for older Skillset clients. Do not edit that field to perform a release.

A framework-only release updates `metadata.trails` through `bun run plugin:metadata:sync`. That framework-target field changes generated bundle bytes, but by policy it does not require a plugin version change on its own. Any other authored plugin change is a plugin-content release: add Skillset change records, confirm the computed release plan, apply it, and regenerate the marketplace artifacts. One release may update the framework target and plugin version together, but the release packet must report both values independently.

## Stop Rules

Do not run any of these without explicit operator approval:

- publish or mutate package registries;
- mutate Claude marketplace state;
- run `npx skills outfitter-dev/trails` against a real global install target;
- mutate `$HOME/.agents/skills/trails`, `$HOME/.config/claude/skills/trails`, `${CODEX_HOME:-$HOME/.codex}/skills/trails`, or the corresponding `trails-dev` paths.

If an installer or marketplace probe cannot be pointed at a disposable target, mark it externally/manual blocked instead of testing against a real profile.

## Preflight

Start from the stack tip or clean `main` after the plugin refresh stack merges.

```bash
git status --short --branch
bun run plugin:metadata:check
bun run warden:skills:check
bun run warden:agents:check
bun run skillset:check
bun test scripts/__tests__/sync-plugin-metadata.test.ts
bun test scripts/__tests__/check-installed-trails-skill.test.ts
bun test scripts/__tests__/detect-trails-hook.test.ts
bun run ropes:check
git diff --check
```

Run the installed-skill drift check, but interpret it as a release-readiness signal rather than an automatic sync command:

```bash
bun run plugin:installed-skill:check
```

Passing means local installed copies match the repo-bundled plugin skill. Failing means the plugin can still be released, but local/global skill copies must be treated as intentionally decoupled until an operator explicitly refreshes them.

## Dogfood Gate

Use the latest dogfood report from the active release packet before release. Every release packet should name fresh dogfood evidence. The report must cover:

- registry `bun install` succeeds for scaffolded package ranges;
- a repaired disposable app passes typecheck, tests, build, lint, format, CLI smoke, Warden, `testAllEstablished` from `@ontrails/testing/established`, `testSurfaceParity` from `@ontrails/testing/surface-parity`, and the CLI, MCP, and HTTP harness helpers from their matching testing subpaths;
- raw scaffold output findings are recorded, including any lint, format, typecheck, or Warden coaching needed before the disposable app is clean;
- published CLI command coverage is compared against current repo CLI command coverage.

The [0.9.0 release verification](https://linear.app/outfitter/issue/TRL-1645/complete-the-trails-090-stable-release) covered a fresh registry scaffold, a manual CLI/MCP/HTTP install, `trails release check --json` outside the workspace, and all 56 published CLI command paths. Warden flagged an unused `entity.updated` signal in the scaffold. The disposable app removed that registration and excluded only the random-ID `entity.add` example from exact response comparison. A deterministic fixture passed parity across all three surfaces. The entity starter has since been fixed: a new app passes Warden and `testSurfaceParity` without either workaround. Repeat these checks against the candidate release and record any exclusions.

## Bundle Contents

If either bundle needs a version change before publication, state the intended next version in the release PR and issue. Add pending Skillset change records only when `skillset release plan --json` can consume them from the repository's current state baseline; do not land an unusable pending stream. Treat the owning plugin config as a compatibility baseline until an authorized release applies the version.

Plan and apply a plugin-content release with:

```bash
bunx skillset change status --json
bunx skillset release plan --json
bunx skillset release apply --yes --json
bun run skillset:sync
bunx skillset marketplace check trails --json
bunx skillset release plan --json
```

`skillset:sync` renders the bundles and refreshes the local marketplace resolution in one durable operation. The final release plan must be empty and both marketplace entries must report `marketplace-ready` with a locked local resolution. `bun run skillset:check` also runs `skillset change check`, so any plugin source change must have a matching pending or applied change record. A framework-target-only update uses an explicit `bump: none` change record to preserve the policy exception in the ledger.

Skillset 0.27 does not yet treat an established Claude marketplace index as owned during `release apply`. If apply reports only `unmanaged-output-collision` for `.claude-plugin/marketplace.json`, move that generated file to a temporary path outside the repository and rerun apply once. The apply regenerates the file. Restore the backup if apply fails; after success, finish with `skillset:sync`, which reapplies the marketplace resolution after the generic build.

For a framework-only release, run:

```bash
bun run plugin:metadata:sync
bunx skillset change add --scope plugin.trails.skill:trails --bump none --reason "Framework target metadata only; plugin behavior is unchanged." --since origin/main
bunx skillset change add --scope plugin:trails --bump none --reason "Framework target metadata only; plugin behavior is unchanged." --since origin/main
bunx skillset change check --json
bunx skillset release plan --json
bunx skillset release apply --yes --json
bun run skillset:sync
bun run plugin:metadata:check
bunx skillset release plan --json
```

The two `bump: none` records preserve the reviewed no-version-bump decision instead of bypassing release-state evidence. The change check must report every changed source unit as covered, and the final release plan must be empty.

The adopter `trails` bundle includes:

- the adopter README;
- the `trails` skill with its references, templates, and examples;
- the `trails-deploy` skill;
- the `trails-error-format` skill;
- the Claude `trail-engineer` agent, lexicon and pattern rules, and read-only `SessionStart` project detection with non-mutating Warden guidance in the Claude package only.

The contributor `trails-dev` Claude and portable packages include framework doctrine, ADR and Regrade workflows, owner-first and dogfood review, the singular editorial workflow, bundled ADR scripts and editorial samples, and temporary compatibility names. They exclude project-only Clark/Lewis agents and host adapters for `goal-loop` and `local-review`.

Repository metadata tooling, installed-skill drift checks, release packets, and dogfood reports support the release process from the Trails checkout; they are not bundle contents.

## Manual / External Checks

These checks are outside the preflight because they mutate external state or require an approved runtime profile:

- Claude marketplace publish or republish.
- Claude runtime precedence when repo plugins and global installed skills provide the same names.
- `npx skills outfitter-dev/trails` installer behavior for either package against a real profile.
- Global installed skill refresh.

Run them only in an approved disposable target or operator-owned profile, then record the result in the release issue before marking release complete.

## Publication Handoff

Before merging the repository release:

1. Confirm CI is green and the exact release head is current.
2. Confirm local review and remote review have no unresolved P0/P1/P2 findings or bot errors.
3. Confirm the independent `trails` and `trails-dev` plugin versions, then rerun metadata and bundle-boundary checks.
4. Confirm `skillset release plan --json` is empty after an applied release, or valid for intentionally pending records.
5. Record each bundle's version, content hash, and `provenanceHash`, the framework target, marketplace readiness, and installed-skill state in the release packet. Compute content hashes with `bun scripts/hash-skillset-bundle.ts plugin plugin-dev`; the digest covers sorted relative paths and file bytes while excluding `skillset.lock`, whose separate provenance hash is reported beside it.

After merge, run the manual/external checks above only with explicit approval.

If any external step fails, stop and record the exact command, target profile, and failure in the release issue. Do not retry against a real global profile while guessing.
