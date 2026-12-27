---
description: Run Warden on a Trails app, read and fix a finding, deal with a report you disagree with, choose what it checks, and make it a CI check.
---

# Warden

At the end of this guide you can run Warden on your app, fix what it finds, answer a report that is wrong or that you accept, and fail a pull request that breaks a rule.

[Warden](../lexicon.md#warden) reads your source, your [topo](../lexicon.md#topo) and [`trails.lock`](../lexicon.md#trailslock), and reports where they break a Trails rule or disagree with each other. It finds mistakes that the compiler accepts and that your examples may not reach. It does not run your [trails](../lexicon.md#trail), so it does not replace [tests](testing.md).

You need the app from [Getting Started](../start/getting-started.md), with `peak.show` in `src/trails/peak.ts` and a compiled `trails.lock`.

## Run it

From the app's root:

```bash
bunx trails warden
```

```text
Selection: standalone-app (cwd) at /home/you/my-app
## Warden Report

**Result: PASS** | 0 errors, 0 warnings
```

Check the `Selection:` line first. It names the directory that Warden read.

Errors fail the command with exit code 1. Warnings do not, unless you add `--strict`. A lock that is missing or no longer matches the source fails it too, and appears under `### Drift` without being counted as an error. A directory that holds no app fails as well, with a `topo-load` error, because Warden has no topo to check. With `--adapter-check` and no `--depth`, that finding is a warning, so a workspace of adapter packages passes.

The generated `lefthook.yml` runs this command before each `git push`, once Lefthook's hooks are installed in your clone. `bun install` installs them when the directory is already a Git repository. If the check does not run, `bunx lefthook install` installs the hooks or says why it cannot.

## Read a finding and fix it

Give Warden something to find. In `peak.show`, throw the error instead of returning it:

```typescript
if (!peak) {
  throw new NotFoundError(`No peak named "${input.id}"`);
}
```

The compiler has no objection. Warden does:

```text
**Result: FAIL** | 1 errors, 0 warnings

### Errors
- `/home/you/my-app/src/trails/peak.ts:26` — no-throw-in-implementation: Do not throw inside the implementation. Use Result.err() instead.
  - Next: Convert thrown failures in implementations into explicit Result.err() outcomes.
  - Steps: 1. Return Result.err() with the most specific TrailsError subclass available. 2. Use detours for recoverable runtime strategies instead of throwing inside the implementation.
  - Docs: [Trail Rules](https://github.com/outfitter-dev/trails/blob/main/AGENTS.md#trail-rules)
  - Related: `implementation-returns-result`, `no-native-error-result`
```

The first line has the file and line, the name of the rule, and what is wrong. A finding about the app as a whole has `<topo>:1` in place of a file. `Next:` and `Steps:` say what to do, and are there only for some rules. `Docs:` links to the page in the Trails repository that explains the rule.

Put `return Result.err(...)` back and run Warden again. It passes.

To look up a rule, print the list that your installed version enforces:

```bash
bunx trails warden guide
```

Each entry has the rule's severity, the depth it needs and what it protects. Add `--agent-json` to get the guidance as JSON.

## Answer a report that is wrong

Warden reads source without running it, so it can miss what the compiler knows. Move the lookup into a helper to see this. The code uses the `peaks` map from Getting Started. If you have replaced it with the [resource](resources.md), give the helper a second parameter, `peaks: ReadonlyMap<string, z.infer<typeof peakSchema>>`, and pass it `peakStore.from(ctx).all()`:

```typescript
const findPeak = (id: string) => {
  const peak = peaks.get(id);
  return peak
    ? Result.ok(peak)
    : Result.err(new NotFoundError(`No peak named "${id}"`));
};
```

With `implementation: (input) => findPeak(input.id)`, the code is right and `bun test` passes. Warden still fails with `implementation-returns-result: Trail "peak.show": return value is not a recognized Result expression`. It does not work out what the helper returns.

Say it in the type:

```typescript
const findPeak = (
  id: string
): Result<{ elevationM: number; name: string }, NotFoundError> => {
  const peak = peaks.get(id);
  return peak
    ? Result.ok(peak)
    : Result.err(new NotFoundError(`No peak named "${id}"`));
};
```

Warden passes. Most wrong reports end this way: make the fact visible in the code, and the next reader benefits too. The [package README](../../packages/warden/README.md#result-provenance) lists what this rule can follow.

If no honest change to the code satisfies the rule, [open an issue](https://github.com/outfitter-dev/trails/issues) with the finding and the code that caused it.

## Accept an exception

Sometimes the report is right and you want to keep the code as it is. There is no setting that turns off one rule. Use the first of these that fits:

1. **Say so in the contract.** Several rules accept a stated reason. A [resource](resources.md) that cannot have a mock declares `unmockable: { reason: '…' }`. A trail that must not offer a dry run sets `dryRun: false`. Two trails that look alike but mean different things say how in [`meta`](../../packages/warden/README.md#duplicate-public-contracts).
2. **Leave a warning in place.** Warnings are for things a person should decide, and they do not fail the command. A [store](stores.md) whose change signals nobody uses is a common one.
3. **Exclude the file.** See [below](#choose-what-warden-checks). This hides the file from every rule, so keep it for code that is not part of the app.

A `// warden-ignore-next-line` comment works for only a few rules, among them the two about [draft state](draft-state.md). The others ignore it.

## Choose what Warden checks

Create `trails.config.ts` in the app's root to keep generated or scratch files out:

```typescript
export default {
  warden: {
    scope: { exclude: ['src/generated/**'] },
  },
};
```

Globs are relative to the root. Rules that look across files do not see an excluded file either, so excluding one that defines a trail can cause or hide findings elsewhere. To try a glob for one run, use `--scope-exclude 'src/generated/**'`, which replaces the list in the config.

`warden` takes a few more settings, and each has a flag:

| Setting  | Flag         | Values                                          |
| -------- | ------------ | ----------------------------------------------- |
| `depth`  | `--depth`    | `source`, `project`, `topo`, `all` (default)    |
| `failOn` | `--fail-on`  | `error` (default), `warning`                    |
| `drafts` | `--drafts`   | `include` (default), `exclude`, `only`          |
| `lock`   | `--lock`     | `auto` (default), `cached`, `refresh`, `skip`   |
| `format` | `--format`   | `summary` (default), `github`, `json`           |

A flag wins over an environment variable such as `TRAILS_FAIL_ON`, which wins over the file.

Each depth includes the ones before it. `source` reads one file at a time, `project` compares files, and `topo` also loads the app. Only `all` compares the lock. `--pre-push` is a faster preset that stops at `project`, so it does not notice a missing or stale lock. A package that holds trails but no app has no topo to load, so check it with `--depth project`.

In a [workspace](../start/getting-started.md#a-workspace-instead-of-a-standalone-app) with several apps, `--app <id>` limits the topo checks to one of them. [The package README](../../packages/warden/README.md#workspaces) has the details.

## Add it to CI

Run it with the `ci` preset, after your tests:

```yaml
name: check
on:
  pull_request:
  push:
    branches: [main]

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile
      - run: bun test
      - run: bunx trails validate
      - run: bunx trails warden --ci
```

`--ci` checks at every depth, never writes the lock, and prints findings as GitHub annotations, which appear on the changed lines:

```text
::error file=/home/you/my-app/src/trails/peak.ts,line=26::no-throw-in-implementation: Do not throw inside the implementation. Use Result.err() instead.
```

Like a local run, it fails when it finds no app and when `trails.lock` is missing or stale. The workflow also runs `trails validate`, which checks the lock on its own and prints what it compared.

Add `--strict` when warnings should block a merge. On another CI system, add `--format summary`, or `--format json` for a tool to read.

To check that the gate works, open a pull request that throws from an implementation and see it fail.

## Let Warden apply a fix

`--fix` makes the changes Warden marks as safe. Look first:

```bash
bunx trails warden --fix --dry-run
```

Today the safe fixes only replace retired Trails names, so expect this to help after an upgrade and to do nothing for most findings. Without `--dry-run` the changes are written together. If you save one of the files in the meantime, nothing is written. The same goes for a workspace where a selected app's `trails.lock` is damaged or belongs to another app: recompile that app first, or pass `--lock skip` to fix the source without reading locks. Findings it cannot fix still fail the command.

## What some rules can and cannot see

A quiet report is not proof. These are the gaps you are most likely to meet.

### Calls that pass an object

`composes-declarations` and `fires-declarations` compare the calls in an implementation with what the trail declares. They do not check `ctx.compose(show, …)` or `ctx.fire(peakAdded, …)` when the trail or signal is imported from another file. Check `composes` and `fires` yourself when you change such a call.

### Older Versions

A fork is an older [version](../lexicon.md) of a trail that keeps its own `implementation`. It also has its own `composes`, `resources` and `detours`, so Warden compares it with those and not with the trail's. It takes `intent` and `fires` from the trail. A finding names the version, such as `invite.create@1`.

Warden reads only entries written directly in `versions`. An entry held in a variable is not checked, and neither is an archived version, because it cannot run. Rules about style, such as `no-destructured-compose`, skip older versions, so you do not have to change preserved code for them.

### Composition Scope Coverage

`permit.composeScopeCoverage` warns when a trail does not declare a scope that a trail it [composes](composing-trails.md) needs. It follows the whole chain, so a `public` trail in the middle does not hide what is below it. Declare the missing scopes on the trail named in the finding.

Scopes are compared as exact strings, the same way they are enforced at run time. Older [versions](../lexicon.md) of a trail that are not archived are checked too. Warden cannot tell which version a call selects.

### Dry Run

Two error rules check that a [dry run](resources.md#dry-run) changes nothing. They need the topo, so they are silent below `--depth topo`.

- `dry-run-direct-write` reports a file write, a subprocess or a `fetch` that can change something, in a trail whose dry run is derived from its resources. A dry run would do it for real. Move it behind a resource with a `dryRun`. If the implementation already checks `ctx.dryRun` before each change, set `dryRun: true`. If it cannot offer a dry run, set `dryRun: false`.
- `undeclared-dry-run-read` reports a trail that reads `ctx.dryRun` but does not support dry run, where the value is never true. Declare `dryRun: true`, give its resources a `dryRun`, or remove the read.

Both follow the implementation, its [detours](../lexicon.md) and the files they import. They do not see:

- Writes inside installed packages, such as a database client used without a resource.
- Writes through an open file handle, or through a `Bun.file()` or `Request` kept in a variable.
- Files that `scope.exclude` leaves out, or that belong to an app you did not select.
- Code loaded with `import()` or `require()`.
- Trails from a factory whose ID is not a string literal, and the implementations of older forked versions.
- Trails with `intent: 'read'`, which are meant to change nothing.
- Trails whose ID two apps define differently. Check one app at a time with `--app`.

To check by running the code, use [`assertDryRunIsolated`](resources.md#dry-run) on each resource.

## When something goes wrong

- **`FAIL | 0 errors, 0 warnings`** The lock is [stale](troubleshooting.md#trailslock-is-stale). Compile it and commit it with the source change.
- **`topo-load: Topo validation failed`** A trail refers to something the topo does not contain. The finding [names each one](troubleshooting.md#topo-validation-failed-with-1-issues). Warden runs none of its topo rules until you fix them.
- **`warden-config: Invalid file Warden config`** The `warden` section has a key it does not accept. The message names it.
- **CI fails and your machine passes.** `--pre-push` skips the topo and lock checks. Run `bunx trails warden --ci` locally.

For anything else, see [Troubleshooting](troubleshooting.md).

## Where to go next

- [`@ontrails/warden`](../../packages/warden/README.md) covers rules of your own in `.trails/rules.ts`, running Warden from code, workspaces, and CI without the `trails` command.
- [Draft State](draft-state.md) shows what Warden reports while a trail is unfinished.
- [Warden Rules](../contributing/warden-rules.md) is for contributors who add a rule to Trails itself.

Where this comes from: `packages/warden/src/cli.ts`, `config.ts` and `rules/`, `apps/trails/src/trails/warden.ts`, `apps/trails/src/trails/validate.ts`, and their tests.
