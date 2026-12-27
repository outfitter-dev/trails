# @ontrails/warden

Warden checks a Trails app for broken rules and for a `trails.lock` that no longer matches the source. This package holds the rules, the runner, the report formatters and a `warden` command. Most apps use it through `trails warden`.

The [Warden guide](../../docs/guides/warden.md) shows how to run it, read and fix a finding, accept an exception, set its scope and add it to CI. This page covers what the guide leaves out: calling Warden from code, writing rules for one project, workspaces, and the limits of some rules.

Checks that need only the resolved topo, such as whether a composed trail exists, live in `validateTopo()` from `@ontrails/core`.

## Installation

Apps from `trails create` already have this package. To add it to another project:

```bash
bun add --exact -d @ontrails/warden@0.9.0
```

## Run it from code

```typescript
import { runWarden, formatWardenReport } from '@ontrails/warden';

const report = await runWarden({ topo: graph });
console.log(formatWardenReport(report));
```

`runWarden({ tier })` runs one tier: `source-static`, `project-static`, `topo-aware`, `drift` or `advisory`. Omit `tier` for the full run. `formatGitHubAnnotations`, `formatJson` and `formatSummary` take the same report.

`checkDrift` makes only the lock comparison:

```typescript
import { checkDrift } from '@ontrails/warden';

const drift = await checkDrift(process.cwd(), graph);
if (drift.stale) {
  console.log('lock file is stale -- regenerate with `trails compile`');
}
```

If the app module exports overlays, pass them as `{ overlays }` in the third argument, so that the comparison includes what `trails compile` embeds. A stale result names the overlays that differ in `driftedOverlayNamespaces`.

## Find a rule

`trails warden guide` prints the rules of the installed version. In code, use the `wardenRules` and `wardenTopoRules` registries and `listWardenRuleMetadata()`.

## Result provenance

`implementation-returns-result` and `no-redundant-result-error-wrap` share explicit typed resource-method provenance. For a lexical client obtained with `const client = storeResource.from(ctx)`, Warden follows a core `resource<Client>(...)` or `resource<Client, Config>(...)` declaration and direct named imports from relative paths to that exact class's noncomputed instance methods. An explicit `Result<T, E>` signature permits narrowed direct passthrough; `Promise<Result<T, E>>` requires an explicit await before Result inspection. Redundant `Result.err(result.error)` wrapping is warned for the same proven values.

This is bounded source analysis. Warden does not infer factory bodies, inherited methods, bodyless method declarations, overloads, computed/optional method access, arbitrary clients with `isErr()` methods, default imports, or re-export chains for these resource-method witnesses. Receiver reassignment invalidates the witness. For an unresolved resource or helper call, annotate the local result rather than only the enclosing implementation:

Inside the implementation, use `const station: Result<Station, Error> = identity.ensureStation({ name });`, then preserve the narrowed `if (station.isErr()) return station;` path.

Keep direct Err passthrough; do not add a redundant error wrapper to silence provenance diagnostics. Both rules recognize direct Result annotations, including imported aliases, namespace-qualified names, inline core type imports, unions whose every member proves a Result, and intersections composed of proven Results, inline object types, or `unknown`. Opaque intersection members require a direct local Result annotation because an alias may erase the Result through `any`. Locally shadowed Result type names cannot establish that proof. Redundant-wrap coaching requires a positively identified core Result import or inline core type import; the implementation-return diagnostic retains its legacy bare `Result` annotation compatibility. A field containing a Result or a union that may not be a Result does not establish provenance.

## Duplicate public contracts

`duplicate-public-contract` compares normalized contract facts, including authored `meta`. When two trails represent distinct domain facts, declare those facts on the trail: for example, `meta: { correspondenceFact: 'read' }` for observing a message and `meta: { correspondenceFact: 'ack' }` for its explicit acknowledgment. Neither read nor ACK establishes task acceptance or completion. Use meaningful domain values rather than arbitrary tokens to suppress a warning.

Absent or identical metadata still permits duplicate coaching; different object-key order does not create a semantic distinction. Use one contract with aliases/input mappings when the authored contract is truly the same. Regenerate saved artifacts through `trails compile` after adding metadata so Warden sees the facts through normal graph derivation and readback.

## Project-local rules

Projects can carry local Warden rules in `.trails/rules.ts` or direct `.trails/rules/*.ts` files. `runWarden()` and `trails warden` load those files by default for lint runs, then run those rules alongside the built-in registries. Drift-only runs do not import project-local rule modules. Embedders that need only built-in or explicitly provided rules can pass `projectRules: false`.

Warden does not recursively discover nested `.trails/rules` files. Use nested files as private helpers and re-export from a direct entrypoint when a local rule grows. Rule ids must be unique across every project-local module. The retired `trails/warden/rules` location reports a migration diagnostic instead of loading. An export that is not a valid rule reports an error that says why.

Warden uses the shared Trails project-root resolver when a caller does not pass `rootDir` or `--root-dir`, so commands launched from nested directories still load the nearest root `trails.config.*` and its `.trails/rules*` files. An explicit root always wins over discovery.

This is the right home for repo-specific migration checks or governance that has not earned a place in `@ontrails/warden` itself.

A rule module may export `rule`, `rules`, `sourceRule`, `sourceRules`, `topoRule`, or `topoRules`, or use a `default` export. Warden skips `.test.ts` files and files whose names start with `_`; any other direct file without a rule export reports an error. Rules without explicit metadata receive default repo-local source-static or topo-aware metadata so short migration rules can run without extra ceremony. Project-aware source rules that provide `checkWithContext()` default to repo-local project-static metadata.

```typescript
import type { WardenRule } from '@ontrails/warden';

export const rule: WardenRule = {
  name: 'local-contract-check',
  severity: 'error',
  description: 'Local contract examples keep their migration marker.',
  check(sourceCode, filePath) {
    return sourceCode.includes('deprecatedMarker')
      ? [
          {
            filePath,
            line: 1,
            message: 'Replace deprecatedMarker before release.',
            rule: 'local-contract-check',
            severity: 'error',
          },
        ]
      : [];
  },
};
```

## Scope

`warden.scope.exclude` in `trails.config.*` and `--scope-exclude` set what Warden governs. The [guide](../../docs/guides/warden.md#choose-what-warden-checks) shows both. They do not affect Regrade, which has its own `scope.exclude` and `--exclude` for migration plans.

## Workspaces

In a workspace, `trails warden` takes its apps from `workspace.apps` in the config. `--app <id>` narrows the topo-aware rules to one of them. Rules that read source still cover every app. `--apps` is rejected there, because it would be a second list of apps.

From a parent directory, name the config of a workspace below it:

```bash
trails warden --config-path custom/trails.config.ts --app alpha --depth all --format json
```

The path can be relative or absolute. The config must be below the directory that Warden searches, which is the current one unless you pass `--root-dir`. It cannot select a sibling workspace.

Each checked app needs a committed `trails.lock` beside it. Without one, a run that compares the lock (`--depth all`, the default) fails and names the path it looked for. A nested `trails.lock` outside the configured apps is a warning: declare the app or remove the lock. A lock at the workspace root that no app owns is an error.

## The `warden` command

This package has its own command, for a project that does not install `@ontrails/trails`:

```bash
bunx @ontrails/warden@0.9.0 --ci
```

It takes the same presets and settings as `trails warden`. It also still accepts a list of apps, through `warden.apps`, `TRAILS_APPS` or `--apps`, for standalone apps and for migration. In a configured workspace, move that list to `workspace.apps` and use `trails warden`.

On GitHub, a reusable action runs this command after checkout, Bun setup and dependency installation:

```yaml
- uses: outfitter-dev/trails/.github/actions/check@v0.2.3
  with:
    warden-version: 0.9.0
    depth: all
    fail-on: error
```

Without `warden-version`, the action takes the npm version from its own tag, so `@v0.2.3` alone would run Warden `0.2.3`. Always set it when you pin the action to a commit or a branch.

## Trail-based API

Every built-in warden rule is also available as a composable trail. This makes rules queryable, testable, and invocable through any Trails surface.

```typescript
import {
  runTopoAwareWardenTrails,
  runWardenTrails,
  wardenTopo,
} from '@ontrails/warden';

// Inspect the warden rule trails
console.log(wardenTopo.ids()); // ['warden.rule.no-throw-in-implementation', ...]

// Run all rule trails against a source file
const diagnostics = await runWardenTrails(filePath, sourceCode, {
  knownTrailIds: myApp.ids(),
  knownResourceIds: myApp.resourceIds(),
});

// Run built-in topo-aware rule trails once against the resolved graph.
// Overlays let rules ask the app's deploy providers.
const topoDiagnostics = await runTopoAwareWardenTrails(myApp, {
  overlays: trailsOverlays,
});
```

To wrap a custom rule as a trail, import `wrapRule` from the root package entrypoint:

```typescript
import { wrapRule } from '@ontrails/warden';
```

Pass `{ rule, examples }`. For a rule that checks a resolved topo, use `wrapTopoRule` from the same entrypoint. They are the same factories used internally to build the built-in rule trails.

Parser helpers such as `parse`, `walk` and `findStringLiterals` are in `@ontrails/source`.

See the [generated reference](../../docs/reference/api/warden.md) for every export.
