# Dry-run support migration

`--dry-run` used to appear on every CLI command whose trail writes or destroys. Trails passed the flag along as `ctx.dryRun`, and a trail that never read it made its changes anyway. Now a trail offers dry run only when it can keep that promise, and asking for one it cannot keep is an error. This is a breaking 0.x change.

## What changes

[Dry run](../guides/resources.md#dry-run) in the Resources guide has the rules: which trails support it, and what happens to composed trails and signals during one. This list covers what is different from before.

- The CLI adds `--dry-run` only to trails that support it, in the current version or one that `--trail-version` can select. On other commands it is an unknown option.
- `executeTrail`, `run`, and `ctx.compose` return a `ValidationError` for an unsupported dry run, before any resource is created. This includes hosts that set `dryRun: true` through `createContext`.
- HTTP, MCP, the library and the typed client can ask for a dry run too. HTTP reserves the `dryRun` query parameter on trail routes and accepts only `true` or `false`. MCP reserves a boolean `dryRun` argument on every tool whose trail has no field of that name.
- The JSON file and Drizzle SQLite stores support dry run, so a trail that writes only through them offers it again. Both now create their files on first use instead of when the resource is created. Code that expects the file or its schema to exist right after startup must make a query first.
- Lock entries record `access` on resources that declare it and `dryRunCapable` where support is derived. Recompile committed locks with `trails compile`.

Trails that accept `dryRun` in their own input schema keep it as ordinary input, and keep their flag.

## What to do

Find each trail that writes and that you dry run today, then pick the first option that fits:

1. **Its writes go through a resource.** Give that resource a `dryRun` that returns an instance holding writes to itself. Every trail that declares only resources like this gains dry run, with no change to the trail.
2. **The implementation already reads `ctx.dryRun` and changes nothing.** Add `dryRun: true` to the trail.
3. **Neither.** Leave it alone, and dry run is refused instead of writing. Add `dryRun: false` when that is a decision, such as for a trail that sends email.

Mark resources that only read with `access: 'readonly'`, so they do not block the trails that declare them. Check a trail with `deriveDryRunSupport(trail, topo)` from `@ontrails/core`.

Then run Warden with your app's topo. Its two [dry-run rules](../guides/warden.md#dry-run) find trails that gained dry run but still make changes themselves, and trails that read `ctx.dryRun` and no longer support it. Check each resource's `dryRun` with [`assertDryRunIsolated()`](../guides/resources.md#dry-run).
