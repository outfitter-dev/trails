# Trails Library

## New to Trails?

1. **[Why Trails](./why-trails.md)** — The problem, the approach, why contracts beat conventions
2. **[Getting Started](./getting-started.md)** — Install, define your first trail, open CLI/MCP/HTTP surfaces, test it
   - **[Install the Trails CLI](./getting-started.md#installation)** — Homebrew install, update, uninstall, Bun requirement, and optional tap cleanup
3. **[Lexicon](./lexicon.md)** — The terms you'll use every day: trail, implementation, topo, entity, surface, compose, resource, signal, execution layers, tracing

## Release Notes

- **[Stable Cutover Runbook](./releases/stable-cutover.md)** — Initial 0.2.0 cutover to `latest`, publish boundaries, and recovery checks
- **[Migrate Consumers to 0.2.0](./releases/migrate-to-0x.md)** — Preview and apply the temporary manifest bridge from the old 1.0 beta line
- **[Historical Beta Channel Policy](./releases/beta-channel-policy.md)** — Archived beta-era reference for historical migrations; current release operations follow the Stable Cutover Runbook
- **[v1 Vocabulary Transition Workflow](./releases/v1-vocabulary-transition-workflow.md)** — How to run governed vocabulary families through Regrade with census and evidence checks
- **[Plugin Release Runbook](./releases/plugin-release.md)** — Claude plugin/skills refresh, dogfood, and manual publication checks
- **[Trailheads Release Notes](./releases/surface-trailheads.md)** — Release prep, migration posture, and publish path for MCP trailheads
- **[Wayfinder V0 Release Notes](./releases/wayfinder-v0.md)** — Release prep, MCP exposure posture, and non-goals for the first real Wayfinder catalog
- **[Beta 15](./releases/beta15.md)** — Beta 15 release-prep notes and known CLI follow-up work
- **[Beta 15 to Beta 19](./releases/beta15-to-beta19.md)** — Downstream operator guide: package install, surface decisions, `cross`→`compose` rename, trail versioning, adapter authoring, Topography adoption, validation checklist

## Building something?

- **[Architecture](./architecture.md)** — Hexagonal model, package layers, how data flows from trail to surface
- **[API Reference](./api-reference.md)** — Every public export across all packages
- **[Resources Guide](./resources.md)** — Define resources, declare them on trails, test with mock factories
- **[Signals Guide](./signals.md)** — Scaffold typed signals and wire producer and consumer relationships
- **[D1 Schema Migrations](./migration/d1-schema.md)** — Reviewed SQL, explicit bootstrap, and adoption of existing Cloudflare D1 stores
- **[Store Guide](../packages/store/README.md)** — Declare schema-derived stores, bind them with Drizzle, use fixtures and read-only access
- **[KV Guide](../packages/kv/README.md)** — Provider-neutral key-value resources, isolated memory mocks, and binding conformance; runtime and `/testing` contracts in the [API Reference](./api-reference.md)
- **[Blob Guide](../packages/blob/README.md)** — Provider-neutral blob resources, byte/stream bodies, and binding conformance; runtime and `/testing` contracts in the [API Reference](./api-reference.md)
- **[Queue Producer Guide](../packages/queue/README.md)** — Provider-neutral queue producers, recorder mocks, and binding conformance; runtime and `/testing` contracts in the [API Reference](./api-reference.md)
- **[Cloudflare Deployment Bindings](./surfaces/cloudflare.md)** — Native role binding, migration, stream budgets and consumer verification
- **[Store Signal Identity Migration](./store-signal-identity-migration.md)** — Update store-derived signal ids from bare table changes to resource-scoped form
- **[Config Guide](../packages/config/README.md)** — Schema-derived configuration, resolution stack, extensions, profiles
- **[Permits Guide](../packages/permits/README.md)** — Scope-based authorization, auth adapters, permit governance
- **[Observability Guide](../packages/observability/README.md)** — Log/trace sink contracts, built-in sinks, sink composition
- **[Observability Guide](../packages/observability/README.md)** — Sinks, developer-state tooling, sampling, and OTel export
- **[Testing Guide](./testing.md)** — TDD with examples, `testAll()`, contract testing, surface harnesses

## Adding a surface?

- **[CLI Surface](./surfaces/cli.md)** — Shipped today. Flag derivation, output modes, exit codes, `--dry-run`
- **[MCP Surface](./surfaces/mcp.md)** — Shipped today. Tool naming, annotations, progress bridge
- **[Surface Accommodations](./surfaces/surface-accommodations.md)** — How aliases, input mappings, trailheads, and trail forks keep surfaces honest
- **[Trailheads](./surfaces/surface-trailheads.md)** — MCP shaping for dense topos without adding a new core primitive
- **[Typed Clients](../packages/client/README.md)** — Generate a client from an app lock, call trails over HTTP or WebSocket, and check for contract drift
- **[HTTP Surface](./surfaces/http.md)** — Shipped today. Route derivation, Web Fetch kernel, Hono adapter, Bun-native serving, webhook activation
- **[Cloudflare Workers Host](../adapters/cloudflare/README.md)** — HTTP/queue hosting, env resources, and the structural MCP factory slot; real MCP transport integration remains a separate gate
- **[Trailhead Parity](./surfaces/surface-trailhead-parity.md)** — Deferred CLI/HTTP parity decision after MCP proves grouped rendering
- **RPC Surface, hosted on WebSocket** — JSON-RPC 2.0 over `@ontrails/rpc`, landing with its Bun WebSocket host. See [Horizons](./horizons.md) for the direction.

## Governing your codebase?

- **[Warden](./warden.md)** — Trails correctness rules, rule-home boundaries, drift detection, CI integration
- **[Topography](../packages/topography/README.md)** — TopoGraphs, durable artifact helpers, semantic diffing, lock manifests, topo-store persistence, and Wayfind graph-read query APIs

## Contributing to Trails?

- **[Contributing Guide](./contributing/README.md)** — House guides for changing the Trails repository
- **[Language Styleguide](./contributing/language-styleguide.md)** — How to write about Trails terms precisely, starting with `implementation`
- **[Code Standards](./contributing/code-standards.md)** — TSDoc, source anchors, escape-hatch criteria, and code-shape conventions
- **[Codebase Navigation](./contributing/codebase-navigation.md)** — Repo orientation, source-of-truth locations, generated files, and symbol navigation
- **[Agent Guidance Ownership](./contributing/agent-guidance-ownership.md)** — Repo-local, contributor-plugin, adopter-plugin, and generated Skillset boundaries
- **[Warden Rules](./contributing/warden-rules.md)** — Methodology for durable Warden rules, owner-held rule data, and rule-family collapse

## Design decisions

- **[ADR-0000: Core Premise](./adr/0000-core-premise.md)** — Why contracts, why Result, why derive
- **[ADR-0001: Naming Conventions](./adr/0001-naming-conventions.md)** — How and why we chose every term
- **[ADR-0002: Built-In Result Type](./adr/0002-built-in-result-type.md)** — Own the Result primitive, zero dependencies
- **[ADR-0003: Unified Trail Primitive](./adr/0003-unified-trail-primitive.md)** — One `trail()`, composition as a property
- **[ADR-0004: Intent as a First-Class Property](./adr/0004-intent-as-first-class-property.md)** — One field drives all surface behavior
- **[ADR-0005: Framework-Agnostic HTTP Route Model](./adr/0005-framework-agnostic-http-route-model.md)** — `HttpRoute[]` with thin adapter packages
- **[ADR-0006: Shared Execution Pipeline](./adr/0006-shared-execution-pipeline.md)** — One `executeTrail`, Result-returning builders
- **[ADR-0007: Governance as Trails](./adr/0007-governance-as-trails.md)** — Warden rules are trails, AST-based analysis
- **[ADR-0008: Deterministic Surface Derivation](./adr/0008-deterministic-trailhead-derivation.md)** — Explicit lookup tables for every surface
- **[ADR-0009: First-Class Resources](./adr/0009-first-class-resources.md)** — Dependency declarations, lifecycle, testing, governance
- **[ADR-0010: Trails-Native Infrastructure](./adr/0010-native-infrastructure.md)** — Workspace layout, `.trails/` directory, shared database
- **[ADR-0011: Schema-Driven Config](./adr/0011-schema-driven-config.md)** — Typed configuration from schemas
- **[ADR-0012: Adapter-Agnostic Permits](./adr/0012-connector-agnostic-permits.md)** — Permission model independent of surface
- **[ADR-0013: Tracing](./adr/0013-tracing.md)** — Runtime recording primitive
- **[ADR-0014: Core Database Primitive](./adr/0014-core-database-primitive.md)** — Shared `trails.db`, subsystem schema versioning
- **[ADR-0015: Topo Store](./adr/0015-topo-store.md)** — Queryable relational rendering of the resolved graph
- **[ADR-0016: Schema-Derived Persistence](./adr/0016-schema-derived-persistence.md)** — `store()` declaration, adapter binding, fixtures
- **[ADR-0017: The Serialized Topo Graph](./adr/0017-serialized-topo-graph.md)** — Lockfile as resolved graph
- **[ADR-0018: Signal-Driven Governance](./adr/0018-signal-driven-governance.md)** — Governance through signals
- **[ADR-0019: Hierarchical Command Trees](./adr/0019-hierarchical-command-trees-from-trail-ids.md)** — Full CLI path derivation from dotted trail IDs
- **[ADR-0020: Structured CLI Input](./adr/0020-flags-for-fields-structured-input-on-the-cli.md)** — Flags for fields, JSON/file/stdin channels
- **[ADR-0021: Draft State Containment](./adr/0021-draft-state-stays-out-of-the-resolved-graph.md)** — Draft state stays out of the resolved graph
- **[ADR-0022: Drizzle Binds Schema-Derived Stores to SQLite](./adr/0022-drizzle-store-connector.md)** — Drizzle binds schema-derived stores to SQLite
- **[ADR-0023: Simplifying the Trails Lexicon](./adr/0023-simplifying-the-trails-lexicon.md)** — Brand-vs-plain heuristic, four pre-1.0 renames, vocabulary → lexicon

## Migration Guides

- **[Logging to Observe](./migration/logging-to-observe.md)** — Move off the retired `@ontrails/logging` package
- **[Dry Run Support](./migration/dry-run-support.md)** — What to change when `--dry-run` leaves a write or destroy trail
- **[Connector to Adapter](./migration/connector-to-adapter.md)** — Move current-facing package taxonomy to adapters
- **[Trailhead to Surface](./migration/trailhead-to-surface.md)** — Move active surface vocabulary from trailhead to surface

## Where to next?

- **[Horizons](./horizons.md)** — the RPC surface, mounts, packs, guide-driven SDKs, and the post-v1 roadmap
