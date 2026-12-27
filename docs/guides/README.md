---
description: Index of the task guides for app authors, covering testing, troubleshooting, resources, composition, storage, signals, permits, configuration, observability, Warden and the example apps.
---

# Guides

Each guide helps you finish one task in an app you are building. Some live beside the package they describe, and this index lists them with the rest.

To open an app on a surface, use the [surfaces index](../surfaces/README.md). To look up one exact name, use the [reference index](../reference/README.md).

## Where to begin

Start with [Testing](testing.md), because the examples on a trail are its first tests. Then read [Resources](resources.md) when a trail needs something outside itself.

## Pages

### Write and check trails

- [Testing](testing.md): write a trail from its examples, add edge-case scenarios, and use the surface harnesses.
- [Resources](resources.md): declare a database, cache or API client with a mock and a dry run, and use it from a trail.
- [Composing trails](composing-trails.md): build one trail out of others, pass their errors through, and run them in parallel.
- [Permits](permits.md): require scopes on a trail, identify callers on the CLI, MCP and HTTP, and test the allowed and refused paths.
- [Sign-in](sign-in.md): accept tokens from an identity provider and add login to a CLI.
- [Signals](signals.md): fire a typed signal from one trail, consume it in another, and see what a failing consumer does.
- [Schedules](schedules.md): run a trail on a cron schedule, test it, and choose where the schedule runs.
- [Draft State](draft-state.md): sketch trails before their dependencies exist, test them apart from the app, and promote them.
- [Warden](warden.md): run the rule checks, fix or answer a finding, choose what is checked, and add it to CI.

### Fix a problem

- [Troubleshooting](troubleshooting.md): find an error message or unexpected behavior, fix it and confirm the fix.

### Store and move data

- [Stores](stores.md): keep records in SQLite or JSON files, derive the CRUD trails, test them, and change the schema later.
- [Store](../../packages/store/README.md): look up versioned tables, change signals, read-only access and support for your own binding.
- [Drizzle](../../adapters/drizzle/README.md): see when the SQLite database is created and what a dry run copies.
- [KV](../../packages/kv/README.md): use key-value storage without naming a provider, with an isolated memory mock.
- [Blob](../../packages/blob/README.md): use object storage without naming a provider, with an isolated memory mock.
- [Queue](../../packages/queue/README.md): send to a queue without naming a provider, and test with an isolated recorder.

### Configure and operate

- [Config](../../packages/config/README.md): define a config schema, layer profiles and environment values over it, and read the result from a trail.
- [Observability](../../packages/observability/README.md): send logs and traces to console, file or memory sinks, and find the developer store and OpenTelemetry export.
- [Ship on Cloudflare](ship-on-cloudflare.md): deploy an app to Workers with KV, a protected write, a schedule, MCP and static files.
- [Deploy facts](../../packages/deploy/README.md): record the bindings, triggers and secrets an app needs from any deploy provider.
- [Pino](../../adapters/pino/README.md): forward Trails log records to a Pino logger.
- [LogTape](../../adapters/logtape/README.md): forward Trails log records to LogTape.

### Read a complete app

- [Trails demo](../../apps/trails-demo/README.md): read a small create, delete and search app that runs on CLI, MCP and HTTP.
- [Packlist](../../examples/packlist/README.md): read a gear-list app with a store, derived signals and a schema version change.
- [Junction](../../examples/junction/README.md): read a webhook relay that verifies, stores and delivers again over HTTP.
- [Switchback](../../examples/switchback/README.md): read a feature-flag app used as a library, CLI commands and MCP tools.
- [Stash](../../examples/stash/README.md): read a snippet service with revisions, secret snippets and search on MCP, HTTP and CLI.
- [Lookout](../../examples/lookout/README.md): read an uptime monitor driven by schedules and signals.
