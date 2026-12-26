# Warden

Warden is Trails' correctness surface. It catches code-level framework drift, reports stale topo lock state, and exposes built-in rules as trails so governance stays inspectable and composable.

Structural graph checks that can be answered from the resolved topo belong in `validateTopo()` from `@ontrails/core`. Warden owns checks that need source inspection, project context, topo-aware analysis, or drift reporting.

Use [Warden Rules](../contributing/warden-rules.md) when authoring or auditing rules. It defines the survival tests, owner-data expectations, and family-collapse criteria for durable rules.

## Rule Homes

Use Warden for durable Trails correctness:

- trail, implementation, `Result`, detour, resource, topo, or surface doctrine
- checks that compare declarations to actual usage, such as `composes` or `resources`
- checks that need project-wide context or the resolved topo
- checks that should be available through the public Trails CLI or programmatic Warden API
- checks whose rule shape should itself remain a Trails trail

Use the private `@ontrails/oxlint-plugin` package for repo-local hygiene:

- temporary cleanup checks used during hardening
- house-style preferences for this repository, not Trails consumers
- file-local checks that are useful through Ultracite/Oxlint editor feedback
- checks that do not need topology, derivation, runtime invocation, or multi-trail comparison

The private plugin is a convenience for this repo. It is not a consumer-facing dependency, and it should not become the place where framework doctrine quietly accumulates.

## Warden Tiers

Warden rules can operate at several levels:

- **Source-static** rules inspect one file at a time.
- **Project-static** rules inspect source with package or project context.
- **Topo-aware** rules inspect the resolved topo.
- **Drift** checks compare generated artifacts with current source truth.
- **Advisory** checks point at incomplete or risky framework usage without necessarily failing the build.

The tier affects execution shape, not ownership. A source-static check can still be Warden-owned when it enforces public Trails semantics. Built-in rule classifications are exposed as metadata from `@ontrails/warden`; use that metadata when tooling needs to group rules by tier, scope, or lifecycle. `runWarden({ tier })` can execute one tier at a time; omitting `tier` preserves the full lint-plus-drift run.

## Running Warden

Local development usually goes through the integrated Trails CLI:

```bash
bun trails warden
bun trails warden --pre-push
bun trails warden --fix --dry-run
```

`trails warden --fix` applies the source fixes Warden marks as safe. It writes them together, after the saved app evidence passes its check, so a run that fails that check leaves the source unchanged. So does a run where one of those files was saved in the meantime. Add `--dry-run` to list the proposed fixes without writing them.

In a configured workspace, the integrated operator derives topo targets from static `workspace.apps`. Use `trails warden --app <id>` to narrow topo-aware rules to one app; project-wide source and project facts remain in scope. The operator rejects `--apps` in that workspace because it would introduce a second app catalog.

From a parent directory, an explicit config can select a descendant workspace within the discovery boundary:

```bash
trails warden --config-path custom/trails.config.ts --depth all --format json
trails warden --config-path custom/trails.config.ts --app alpha --depth all --format json
```

The first command reports workspace extent, the config's workspace root and configured apps, and `config-path` selection provenance. The second reports the configured app and `app` provenance. Relative and absolute explicit paths identify the same config file. `--root-dir` still fixes the discovery boundary; in-workspace CWD selection, omitted-config discovery, and containment checks are unchanged. An explicit config does not enable sibling or cross-collection selection.

The project-static `workspace-lock-ownership` rule checks the same collection boundary without deriving identity from files it finds. A nested `trails.lock` outside configured app roots is a warning with its root-relative path, source-collection provenance, and declare-or-remove coaching. An unowned lock at the workspace root is a forbidden aggregate and reports as an error. Scope exclusions and typed nested repository, worktree, and submodule boundaries remain outside this census.

These CI examples target the direct Warden bin from the normal `0.9.0` release:

```bash
bunx @ontrails/warden@0.9.0 --ci
```

The direct bin retains `warden.apps`, `TRAILS_APPS`, and `--apps` compatibility for standalone apps and migration. Configured workspaces should move the persistent list to `workspace.apps` and use the integrated operator when they need stable app-ID selection.

`--ci` is a preset on the Warden bin. It runs all depths, emits GitHub annotations by default, fails on errors, and suppresses lockfile mutation. Use `--fail-on warning` or `--strict` when warnings should block the run.

GitHub adopters can use the reusable action after checkout, Bun setup, and dependency installation. The example keeps the action at `v0.2.3` and sets `warden-version` to run Warden `0.9.0` from npm.

```yaml
jobs:
  warden:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile
      - uses: outfitter-dev/trails/.github/actions/check@v0.2.3
        with:
          warden-version: 0.9.0
          apps: trails,trails-demo
          depth: all
          fail-on: error
```

The action runs the version-pinned Warden bin. When the action is used from a version tag such as `@v0.2.3`, it runs `@ontrails/warden@0.2.3` by default; use the `warden-version` input when the action tag and npm package version must intentionally diverge, as above. Workflows that pin the action by SHA or by a non-version branch must set `warden-version` explicitly because those refs do not identify an npm package version. Framework PR CI should keep using the local workspace bin so PRs test branch code rather than the latest published package.

For non-GitHub CI, call the bin directly after installing Bun and project dependencies:

```bash
bunx @ontrails/warden@0.9.0 --ci --apps trails,trails-demo --fail-on error
```

## Composition Scope Coverage

The topo-aware `permit-governance` rule includes `permit.composeScopeCoverage`: a warning when a trail does not declare every scope required by the trails it can reach through `composes`. The walk is transitive, so a public intermediate trail cannot hide a protected descendant's requirement. Public and undeclared permits count as empty scope sets; public or undeclared children add no requirement of their own but do not stop traversal.

Declare the missing scopes on the composing parent. Comparisons use exact scope strings, matching runtime enforcement. Findings deduplicate and sort missing scopes per parent; cycles terminate. The check includes current declarations and every non-archived historical fork, reflecting the permit contract shared across versions. The topo does not record a call's version option, so the rule does not infer which version a particular invocation selects; revisions use the current implementation graph. Existing reference checks own missing targets and unsupported versions. The rule does not execute implementations or change runtime permit enforcement. Use `--fail-on warning` when this governance warning should block CI.

## Dry Run

Two error rules keep the [dry run](./resources.md#dry-run) promise honest. Both read whether each trail supports dry run from the loaded topo, so they run at `--depth topo` and above and report nothing when Warden runs on source alone. When two apps define different trails under one ID and Warden gets different dry-run answers for them, it cannot tell which definition is which, so both rules skip that ID. Check one app at a time with `--app`.

- `dry-run-direct-write` covers trails whose support is derived from their resources. It reports filesystem writes, subprocesses, and `fetch` calls that can change something when the implementation makes them itself, because a dry run would make them too. Move the write behind a resource with a `dryRun`. If the implementation already checks `ctx.dryRun` before every change, set `dryRun: true` on the trail. If the trail cannot offer a dry run, set `dryRun: false`.
- `undeclared-dry-run-read` covers trails that do not support dry run. It reports a read of `ctx.dryRun`, which is never true there. Declare `dryRun: true`, give the trail's resources a `dryRun`, or remove the read.

Both follow the implementation, its detours, and the project files they import. In a workspace, each app's own topo answers for the files under its root, so files of an app you did not select are skipped. They cannot see everything, so a quiet result is not proof. These stay out of reach:

- Writes inside installed packages, including database clients a trail uses without a resource.
- Writes through an open file handle, or through a `Bun.file()` or `Request` kept in a variable.
- Files that `warden.scope.exclude` leaves out.
- Dynamic `import()` and `require()`.
- Trails built by a factory whose ID is not a string literal.
- The implementations of fork version entries.
- Trails with `intent: 'read'`. Both rules skip them, because reading is meant to change nothing.

For a check that runs the code, use `assertDryRunIsolated()` from [`@ontrails/testing`](../../packages/testing/README.md) on each resource.

## Authoring Durable Rules

Durable Warden rules should explain the doctrine they enforce. When adding one:

1. Name the Trails concept the rule protects.
2. Decide the narrowest tier that can answer the question.
3. Keep framework knowledge in owner modules when possible instead of duplicating string lists inside the rule.
4. Wrap built-in rules as trails, in line with [ADR-0036](../adr/0036-warden-rules-ship-only-as-trails.md).
5. Add TSDoc to exported helpers, rule types, and public rule factories when the contract is not obvious from the type.
6. Add examples or focused tests that show both the accepted shape and the diagnostic shape.

Rule-owned deny lists are still allowed when they are intentionally policy, not duplicated framework data. For example, a curated set of forbidden surface type names can remain local to a rule until another independent consumer needs the same list.

## Repo-Local Oxlint Plugin

The repo-local plugin lives in `packages/oxlint-plugin`, builds to `dist`, and is loaded by the root `oxlint.config.ts`. The root `ropes:check` and `format:fix` scripts build it before Oxlint loads the config.

Current local rules are intentionally low-blast:

- `no-console-in-packages` keeps package code quiet, with exceptions for `observability`, `http`, `cloudflare`, `drizzle`, and `hono`.
- `no-process-exit-in-packages` keeps hard exits out of packages except the `commander` adapter.
- `no-process-env-in-packages` keeps environment access close to config, CLI, and core boundaries.
- `no-deep-relative-import` discourages fragile upward imports.
- `no-nested-barrel` starts permissive with `maxDepth: 2`.
- `no-retired-lexicon-terms` rejects retired [lexicon](../lexicon.md) terms in source symbols.
- `prefer-bun-api` nudges agents toward Bun-native APIs where the mapping is clear.
- `snapshot-location` keeps snapshots near the tests that own them.
- `temp-audit-direct-framework-writes` is a temporary audit scan that runs at warning severity.
- `test-file-naming` keeps test discovery predictable.

If a local rule starts enforcing Trails semantics rather than repository hygiene, promote the idea to Warden or write a follow-up issue explaining why it should stay local.

## Deferred Tightening

Progressive hygiene belongs in separate issues with baselines and deletion triggers, because each one needs evidence before it becomes policy. The first three evaluations are closed: `TRL-550` (`max-file-lines`), `TRL-551` (nested barrel depth), and `TRL-552` (`prefer-bun-api` mappings). There is no `max-file-lines` rule today, and `no-nested-barrel` still uses `maxDepth: 2`.
