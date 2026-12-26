---
description: Index of the migration guides for existing Trails apps, covering changed behavior in 0.x and the names and artifacts retired before it.
---

# Migration

Use these guides when an app you already have needs to change because a Trails contract, name or generated file changed. A new app does not need them.

## Where to begin

If your app still uses `1.0.0-beta` packages, begin with [Migrate Trails Consumers to 0.2.0](../releases/migrate-to-0x.md) and the [Beta 15 to Beta 19 guide](../releases/beta15-to-beta19.md). Otherwise open only the guide that names what broke. When you finish one, run your tests, `trails validate` and `trails warden`.

## Pages

### Changed behavior

- [Permit identity](permit-identity.md): add the required `actors` field to permits, and pass host identity as a launch credential.
- [Dry-run support](dry-run-support.md): decide what to do when a trail no longer accepts `--dry-run`.
- [D1 schema migrations](d1-schema.md): apply reviewed SQL before your code runs, and adopt a database that Trails created for you.
- [Store signal identity](store-signal-identity.md): update store signal IDs to the form that includes the resource.
- [Layer evolution](layer-evolution.md): replace the removed layer exports and move custom layers to the typed `Layer`.
- [TopoGraph artifact family](topograph-artifact-family.md): replace the older lock files with one committed `trails.lock` for each app.

### Retired names

- [Cross to compose](cross-to-compose.md): rename the `cross` family to `compose`.
- [Connector to adapter](connector-to-adapter.md): rename connector packages, paths and config to adapter.
- [Trailhead to surface](trailhead-to-surface.md): rename the older use of trailhead to surface.
- [Logging to observability](logging-to-observe.md): replace the retired `@ontrails/logging` package.
