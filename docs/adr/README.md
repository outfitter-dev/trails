# Architecture Decision Records

ADRs document the significant design decisions behind Trails — the choices that, if reversed, would produce a different framework. They capture the context, the decision, the consequences, and the alternatives considered.

## Index

| ADR | Title | Status |
| --- | --- | --- |
| [0000](0000-core-premise.md) | Core Premise — Contract-First, Surface-Agnostic Design | Accepted |
| [0001](0001-naming-conventions.md) | Naming Conventions — Guessable API Through Structural Rules | Accepted |
| [0002](0002-built-in-result-type.md) | Built-In Result Type | Accepted |
| [0003](0003-unified-trail-primitive.md) | Unified Trail Primitive | Accepted |
| [0004](0004-intent-as-first-class-property.md) | Intent as a First-Class Property | Accepted |
| [0005](0005-framework-agnostic-http-route-model.md) | Framework-Agnostic HTTP Route Model | Accepted |
| [0006](0006-shared-execution-pipeline.md) | Shared Execution Pipeline with Result-Returning Builders | Accepted |
| [0007](0007-governance-as-trails.md) | Governance as Trails with AST-Based Analysis | Accepted |
| [0008](0008-deterministic-trailhead-derivation.md) | Deterministic Surface Derivation | Accepted |
| [0009](0009-first-class-resources.md) | First-Class Resources | Accepted |
| [0010](0010-native-infrastructure.md) | Trails-Native Infrastructure Pattern | Partially-superseded (amended 2026-10-28) |
| [0011](0011-schema-driven-config.md) | Schema-Driven Config | Accepted |
| [0012](0012-connector-agnostic-permits.md) | Adapter-Agnostic Permits | Accepted |
| [0013](0013-tracing.md) | Tracing — Runtime Recording Primitive | Partially-superseded |
| [0014](0014-core-database-primitive.md) | Core Database Primitive | Accepted |
| [0015](0015-topo-store.md) | Topo Store | Accepted |
| [0016](0016-schema-derived-persistence.md) | Schema-Derived Persistence | Accepted |
| [0017](0017-serialized-topo-graph.md) | The Serialized Topo Graph | Partially-superseded |
| [0018](0018-signal-driven-governance.md) | Signal-Driven Governance | Accepted |
| [0019](0019-hierarchical-command-trees-from-trail-ids.md) | Hierarchical Command Trees from Trail IDs | Accepted |
| [0020](0020-flags-for-fields-structured-input-on-the-cli.md) | Flags for Fields, Structured Input on the CLI | Accepted |
| [0021](0021-draft-state-stays-out-of-the-resolved-graph.md) | Draft State Stays Out of the Resolved Graph | Accepted |
| [0022](0022-drizzle-store-connector.md) | Drizzle Binds Schema-Derived Stores to SQLite | Accepted |
| [0023](0023-simplifying-the-trails-lexicon.md) | Simplifying the Trails Lexicon | Accepted |
| [0024](0024-typed-trail-composition.md) | Typed Trail Composition | Accepted |
| [0025](0025-composition-testing.md) | Composition Testing | Accepted |
| [0026](0026-error-taxonomy-as-transport-independent-behavior-contract.md) | Error Taxonomy as Transport-Independent Behavior Contract | Accepted |
| [0027](0027-visibility-and-filtering.md) | Trail Visibility and Surface Filtering | Accepted |
| [0028](0028-concurrent-crossing.md) | Concurrent Trail Composition | Accepted |
| [0029](0029-connector-extraction-and-the-with-packaging-model.md) | Adapter Extraction and Composition Around Core Contracts | Accepted (amended 2026-10-28) |
| [0030](0030-contours-as-first-class-domain-objects.md) | Contours as First-Class Domain Objects | Accepted |
| [0031](0031-backend-agnostic-store-schemas.md) | Backend-Agnostic Store Schemas | Accepted |
| [0032](0032-derivetrail-and-trail-factories.md) | deriveTrail() and Trail Factories | Accepted |
| [0033](0033-detour-execution-for-recovery.md) | Detour Execution for Recovery | Accepted |
| [0034](0034-store-accessor-contract-refinement-lessons-from-two-backends.md) | Store Accessor Contract Refinement: Lessons from Two Backends | Accepted |
| [0035](0035-surface-apis-render-the-graph.md) | Surface APIs Render the Graph | Accepted |
| [0036](0036-warden-rules-ship-only-as-trails.md) | Warden rules ship only as trails | Accepted |
| [0037](0037-owner-first-authority.md) | Owner-First Authority | Accepted |
| [0038](0038-typed-signal-emission.md) | Typed Signal Emission | Accepted |
| [0039](0039-reactive-trail-activation.md) | Reactive Trail Activation | Accepted |
| [0040](0040-resource-scoped-store-signal-identity.md) | Resource-Scoped Store Signal Identity | Accepted |
| [0041](0041-unified-observability.md) | Unified Observability | Accepted |
| [0042](0042-core-topography-boundary-doctrine.md) | Core/Topography Boundary Doctrine | Accepted |
| [0043](0043-layer-evolution.md) | Layer Evolution | Accepted (amended 2026-05-04) |
| [0044](0044-trail-versioning.md) | Trail Versioning | Superseded |
| [0045](0045-v1-resolved-graph-error-scope.md) | v1 Resolved Graph Error Scope | Accepted |
| [0046](0046-lock-v3-artifact-family.md) | Lock v3 Artifact Family | Superseded |
| [0047](0047-stable-release-line-discipline.md) | Stable Release Line Discipline | Accepted |
| [0048](0048-trail-versioning-v3.md) | Trail Versioning v3 | Accepted |
| [0049](0049-composition-is-compose-not-cross.md) | Composition is `compose`, not `cross` | Accepted |
| [0050](0050-surface-accommodations-preserve-trail-identity.md) | Surface Accommodations Preserve Trail Identity | Accepted |
| [0051](0051-package-ownership-follows-natural-altitude.md) | Package Ownership Follows Natural Altitude | Accepted (amended 2026-10-28) |
| [0052](0052-overlays-one-extension-mechanism.md) | Overlays Are the Lock's One Extension Mechanism | Accepted |
| [0053](0053-regrade-moves-governed-contract-change.md) | Regrade Moves Governed Contract Change | Accepted |
| [0054](0054-project-substrate-names-its-truth.md) | Project Substrate Names Its Truth | Accepted |
| [0055](0055-mcp-stateless-core-on-sdk-v2.md) | MCP Targets the Stateless Core on SDK v2 | Accepted |
| [0056](0056-permits-as-oauth-resource-server.md) | Permits Make Trails an OAuth Resource Server | Accepted |
| [0057](0057-auth-adapter-packaging.md) | Provider Auth Adapters Own Their Package Boundaries | Accepted |
| [0058](0058-deploy-derives-from-the-topo.md) | Deploy Derives from the Topo | Accepted |
| [0059](0059-durable-subscriptions-over-signals.md) | Durable Subscriptions Share One Delivery Model | Accepted |
| [0060](0060-cli-credentials-and-app-login.md) | CLIs Sign In Through the App's Provider | Accepted |
| [0061](0061-skills-as-a-served-guidance-surface.md) | Skills Are a Served Guidance Surface | Accepted |
| [0062](0062-documentation-architecture.md) | Documentation Architecture | Accepted |
