---
description: Routes readers of the Trails docs by what they are trying to do, from understanding the idea and building a first app to lookup, migration and contributing.
---

# Trails Documentation

Trails is a contract-first TypeScript framework: you define a capability once as a [trail](./lexicon.md#trail), and the CLI, MCP, HTTP and RPC surfaces are derived from it. Pick the line that matches what you are doing.

## I am new to Trails

1. [Why Trails](./start/why-trails.md): understand the idea, why it holds and what it costs, in a few minutes.
2. [Getting Started](./start/getting-started.md): create an app, write and test a trail, open it on a second surface and query its contract.
3. [Start Here](./start/README.md): see what to learn next, in order, with the outcome of each step.

## I am building an app

- [Results and errors](./concepts/results-and-errors.md): choose an error class, pass failures between trails, recover with a detour, and see what each surface shows the caller.
- [Testing](./guides/testing.md): run examples as tests, add edge-case scenarios, and use the CLI, MCP and HTTP harnesses.
- [Resources](./guides/resources.md): declare a database, cache or API client with a mock, and use it from a trail.
- [Signals](./guides/signals.md): scaffold a typed signal and wire the trails that fire and consume it.
- [Draft State](./guides/draft-state.md): sketch trails, signals and resources before their dependencies exist, without affecting the established graph.
- [Store guide](../packages/store/README.md): declare schema-derived stores, bind them with Drizzle, and use fixtures and read-only access.
- [KV guide](../packages/kv/README.md): use provider-neutral key-value resources with isolated memory mocks.
- [Blob guide](../packages/blob/README.md): use provider-neutral blob resources with byte and stream bodies.
- [Queue producer guide](../packages/queue/README.md): send to provider-neutral queues and assert on them with recorder mocks.
- [Permits guide](../packages/permits/README.md): require scopes on a trail and resolve identity through an auth adapter.
- [Observability guide](../packages/observability/README.md): log and trace sink contracts, built-in sinks, sink composition and trace rendering; `/dev` for trace query/status, the local `trails.db` store and sampling; `/otel` for OpenTelemetry export.
- Complete example apps to read: [Switchback](../examples/switchback/README.md) (feature flags), [Packlist](../examples/packlist/README.md) (gear lists and a store), [Junction](../examples/junction/README.md) (an HTTP webhook relay), [Lookout](../examples/lookout/README.md) (an uptime monitor with schedules and signals) and [Stash](../examples/stash/README.md) (self-hosted gists).

## I am adding or shaping a surface

Every surface listed here ships today.

- [CLI surface](./surfaces/cli.md): flag derivation, positional arguments, output modes, exit codes and `--dry-run`.
- [MCP surface](./surfaces/mcp.md): tool naming, annotations, examples, progress and filtering.
- [MCP over HTTP](./surfaces/mcp-http.md): serve the same MCP tools from a Web-standard fetch handler.
- [HTTP surface](./surfaces/http.md): route derivation, verbs from intent, status codes, Hono and Bun-native serving, and webhook activation.
- [RPC surface](../packages/rpc/README.md): JSON-RPC 2.0 over the Bun WebSocket host in `@ontrails/rpc/websocket`.
- [Library surface](../packages/library/README.md): call trails as typed TypeScript functions and generate an importable package.
- [Typed clients](../packages/client/README.md): generate a client from an app lock, call trails over HTTP or WebSocket, and check for contract drift.
- [Cloudflare Workers host](../adapters/cloudflare/README.md): HTTP, queue and scheduled hosting, env resources, and an MCP slot that takes the `@ontrails/mcp/fetch` handler.
- [Cloudflare deployment bindings](./surfaces/cloudflare.md): native role bindings, migration, stream budgets and consumer verification.
- [Surface accommodations](./concepts/surface-accommodations.md): how aliases, input mappings and trailheads fit a surface without changing the trail contract.
- [Trailheads](./surfaces/surface-trailheads.md): group trails into fewer MCP tools for a dense topo.
- [Trailhead parity](./surfaces/surface-trailhead-parity.md): the deferred decision on trailheads for CLI and HTTP.

## I am configuring an app

There is no separate configuration section yet. These pages own the settings.

- [Config guide](../packages/config/README.md): schema-derived configuration, the resolution stack, profiles and diagnostics.
- [Trails CLI reference](../apps/trails/README.md): app selection, `--root-dir`, `--module`, workspaces and the operator commands.
- [Installation](./start/getting-started.md#installation): the standalone `trails` CLI through Homebrew, workspaces, and manual package installs.

## I need to look something up

- [Lexicon](./lexicon.md): every Trails term, defined once.
- [API reference](./reference/api-reference.md): the public exports of each package.
- [Architecture](./concepts/architecture.md): the package layers and how a call travels from a surface to a trail and back.
- [Topo store](./concepts/topo-store.md) and its [reference](./reference/topo-store-reference.md): the queryable database of an app's topology, with schema and query patterns.
- [Tenets](./tenets.md): the principles every design decision is held to.
- [Decision records](./adr/README.md): the generated index of accepted ADRs, and the [draft index](./adr/drafts/README.md).

## I am checking contracts in review or CI

- [Warden](./guides/warden.md): the correctness rules, drift detection and CI integration.
- [Topography](../packages/topography/README.md): TopoGraphs, semantic diffing, lock files, and Wayfinder queries against a committed lock.

## I am upgrading an existing app

- [Migrate to 0.x](./releases/migrate-to-0x.md): move an app from the old 1.0 beta line to the 0.x release line.
- [Permit identity](./migration/permit-identity.md): add the required `actors` field to permits and move host identity to launch credentials.
- [Dry-run support](./migration/dry-run-support.md): what to change when `--dry-run` leaves a write or destroy trail.
- [D1 schema migrations](./migration/d1-schema.md): reviewed SQL, explicit bootstrap, and adopting an existing Cloudflare D1 store.
- [Store signal identity](./migration/store-signal-identity.md): update store-derived signal IDs to the resource-scoped form.
- [Logging to observability](./migration/logging-to-observe.md): move off the retired `@ontrails/logging` package.
- [Layer evolution](./migration/layer-evolution.md): move from the legacy layer model to typed layers.
- [Cross to compose](./migration/cross-to-compose.md): rename the retired `cross` family to `compose`.
- [Connector to adapter](./migration/connector-to-adapter.md): move package taxonomy from connectors to adapters.
- [Trailhead to surface](./migration/trailhead-to-surface.md): move surface vocabulary from trailhead to surface.
- [TopoGraph artifact family](./migration/topograph-artifact-family.md): move to one committed `trails.lock` per app.
- [Beta 15 to Beta 19](./releases/beta15-to-beta19.md): the operator guide for apps still on the beta line.

## I am looking for release records

These pages are records of past releases and the procedures behind them. Newcomers can skip them.

- [Stable cutover runbook](./releases/stable-cutover.md): the release-owner procedure for publishing normal 0.x releases to `latest`, with publish boundaries and recovery checks.
- [Release rules check](./releases/release-rules-check.md): how branch-local release intent is checked before a PR leaves draft.
- [Plugin release runbook](./releases/plugin-release.md): refresh, dogfood and publish the Claude plugin and skills.
- [Trails plugin 0.4.0](./releases/trails-plugin-0.4.0.md): the release packet for the agent-guidance ownership migration.
- [v1 vocabulary reset](./releases/v1-vocabulary-reset.md) and its [transition workflow](./contributing/v1-vocabulary-transition-workflow.md): the record of the vocabulary families and how they were moved.
- [Trailheads release notes](./releases/surface-trailheads.md): release preparation and migration posture for MCP trailheads.
- [Trailhead field notes](./surfaces/surface-trailhead-field-notes.md): observations from real MCP trailhead use.
- [Wayfinder V0 release notes](./releases/wayfinder-v0.md): the first Wayfinder catalog, its MCP exposure and its non-goals.
- [Beta 14](./releases/beta14.md) and [Beta 15](./releases/beta15.md): release notes from the beta line.
- [Historical beta channel policy](./releases/beta-channel-policy.md): archived reference for beta-era migrations.

## I am contributing to Trails

- [Contributing to Trails](./contributing/README.md): the house guides for changing this repository, including language, code standards, navigation, Warden rules and documentation checks.

## I want to know where Trails is going

- [Horizons](./project/horizons.md): what has shipped and the directions under consideration.
