---
id: 58
slug: deploy-derives-from-the-topo
title: Deploy Derives from the Topo
status: accepted
created: 2026-10-27
updated: 2026-12-04
owners: ['[galligan](https://github.com/galligan)']
depends_on: [0, 9, 11, 29, 31, 52]
---

# ADR-0058: Deploy Derives from the Topo

This decision establishes the deployment contract. The packages, commands and migration paths below are implementation work tracked by [TRL-1438](https://linear.app/outfitter/issue/TRL-1438) and its linked issues; acceptance of this ADR does not claim they have shipped.

## Context

### Deployment was out of scope on purpose

ADR-0000 previously listed "hosting, deployment, or runtime service architecture (`trailblaze` is future)" under what it does not decide. That line kept the early framework focused on the contract, the surfaces and governance. It was the right call while the contract was still moving.

### The authored facts are already there

A Trails app already declares most of what a deployment needs:

- **Resources** declare infrastructure with lifecycle and mocks (ADR-0009). Cloudflare resources register an env binding per resource.
- **Activation sources** declare schedules, webhooks and queue consumers.
- **Surfaces** declare what is exposed over HTTP and MCP.
- **Profiles** name deployment environments (ADR-0011).
- **The lock** already carries adapter deployment metadata. `cloudflareOverlay` derives `{ binding, resourceId }` into `overlays.cloudflare`, the shape ADR-0052 calls right on the first try.

The gap is that nothing turns those facts into a deployment. A developer who writes `cloudflareKv('flags', { binding: 'FLAGS' })` writes `FLAGS` again in their Wrangler config. Nothing catches drift between the two. The tenets name this a framework bug: the developer authors information the framework already has.

### Deployment should consume the contract

A provider change needs an inspectable account of resources, triggers, surfaces and secrets. Keeping that account in a separate hand-maintained configuration creates a second description of the app. Deployment should consume the same resolved contract that testing and governance inspect, while the provider's engine continues to own infrastructure state.

## Decision

### Deployment is in scope: derive, orchestrate, never own provider state

Trails derives what an app needs to run, renders it into each provider's own configuration, and hands off to that provider's engine. Trails does not own plan, apply, drift detection or provider state. Provisioning stays with `cf deploy`, Alchemy, Pulumi or the provider's own tool.

This amends ADR-0000's out-of-scope line. Hosting a Trails-run runtime stays out of scope and keeps the `trailblaze` reservation.

### `@ontrails/deploy` and deploy providers

A new `@ontrails/deploy` package owns the provider-neutral deployment facts and the `trails deploy` command family. Each provider (Cloudflare, [Fly.io](https://fly.io), Vercel, later others) is a **deploy provider**: an adapter binding under ADR-0029 that renders the neutral facts and drives that provider's tooling. Deploy providers follow the paved adapter path in the adapter-authoring draft, including a conformance suite.

### The deploy overlay and provider namespaces

`@ontrails/deploy` owns a `deploy` overlay namespace in `trails.lock`, under ADR-0052. This overlay introduces no deploy-specific core lock schema change; the separately owned lock-v6 migration still applies. Its facts are derived from the topo and stay provider-neutral:

- **Resources by role:** each resource's role (`kv`, `store`, `blob`, `queue`) and the binding that realizes it. The field is not named `kind`, which the lexicon already uses for store persistence shape.
- **Activation triggers:** schedules, queue consumers, webhooks and HTTP requirements. Each provider namespace records its realization (native, HTTP callback, or in-process) and constraints. For example, the Cloudflare provider must record UTC-only cron realization and report a schedule with a non-UTC timezone as unsupported, rather than pass it.
- **Host shape:** serverless fetch or long-running process, which decides which surfaces can deploy.
- **Surface endpoints (including the MCP path, so a provider can route it ahead of static assets):** HTTP and MCP over HTTP, and any delivery bindings a surface needs (for MCP subscriptions: a queue, a log store, secrets).
- **Secret names, never values,** per profile.
- **Target-locked facts:** anything that only one provider can realize.

Provider-specific facts nest under the deploy namespace as `deploy.<provider>`, so `deploy.cloudflare` replaces today's `overlays.cloudflare` and everything that overlay carries today moves with it (decided by Matt on 2026-10-28). `@ontrails/deploy` owns the namespace grammar; each provider owns its sub-namespace. Dotted sub-namespaces are separate, separately hashed merge units under lock schema v6, so a Cloudflare-only fact change does not change the neutral unit's hash. Adjacent insertions and changes to the same unit can still conflict. Provider-neutral requirements belong in `deploy`; each provider's realization and constraints belong in its own namespace. These are namespace keys under `overlays`, not a nested provider object inside the neutral hashed unit. The namespace migration can use the existing schema-v5 overlay mechanism from ADR-0052; separately hashed schema-v6 semantics remain part of the lock-v6 draft and require its own acceptance. Migration: `trails compile` rewrites the lock, and `trails wayfind --overlay cloudflare` aliases to `deploy.cloudflare` for one minor.

### Role-level resource contracts are the default authoring shape

Trails author resources against role-level contracts, so the trail never names a provider. `store()` already works this way for tabular data (ADR-0031). KV, blob and queue gain the same treatment: a contract, a mock, and bindings per provider that pass one shared conformance suite.

Provider-specific resources such as today's `cloudflareKv` remain allowed as an escape hatch. The lock marks them target-locked, so lock-in is a visible fact rather than a surprise during an incident.

### Profiles select the binding

A profile chooses the deploy provider and the binding for each role-level resource. For code and configuration within the role contracts supported by both deploy providers, moving an app is a profile change and a redeploy. That is code portability. A stateful move also needs data export, import, cutover and verification, even with zero-downtime migration out of scope. This resolves ADR-0029's deferred profile-based adapter selection direction. The exact authoring shape and the disposition of the `resource-bundles` draft remain open.

### Portability is checked, not hoped for

`trails deploy check --provider <name>` reports which resources have no binding on that provider, which triggers cannot be realized there, and which facts are target-locked. The same facts feed Warden: `unmaterialized-activation-source` becomes provider-aware, so a schedule that would never fire on the chosen provider is a lint finding.

The lock lists every secret name per profile, so `trails` can print a rotation checklist and a "set these on the new provider" checklist.

Store export and import trails, built on backend-agnostic store schemas, plus blob copy, cover moving data between bindings.

### Deploy-time checks: freshness and resolved-config verification

The lock round-trip check proves that source declarations match `trails.lock`. It does not prove that the final provider configuration still carries those facts after the user's own edits and overrides. So `trails deploy` runs two gates before the provider ships anything, and every deploy provider implements both:

1. **Freshness gate.** `trails deploy` recompiles or checks the lock against source and refuses to continue on drift. The deploy path must invoke this gate explicitly rather than rely on a package-script lifecycle hook: a provider engine may use its own framework build path. The seeded `deploy` script calls `trails deploy`, which runs the gate and then invokes `cf deploy`. Calling `cf deploy` directly bypasses the gate, and the docs say so.
2. **Resolved-config verification.** After the provider resolves its configuration, the deploy provider verifies it against the required lock facts. For Cloudflare that means reading the validated Build Output in `.cloudflare/output/v1/` after `cf build`, not the TypeScript source, so user logic in `cloudflare.config.ts` is evaluated first. Concretely, it reads `.cloudflare/output/v1/workers/<name>/worker.config.json` (the main Worker is "default"), which holds the mode-resolved name, env bindings with their types, triggers and exports, plus the build mode from the root `config.json`. It never re-evaluates `cloudflare.config.ts`. The provider implementation must pin the supported Build Output schema, fail closed on an unrecognized shape, and carry fixture tests; the draft's October 28 probe is design input rather than qualification of a shipped implementation. Each required fact must be present, compared by name and type, never by ID, since provisioned bindings carry none: every binding, every trigger, every Durable Object export, and MCP routing ahead of static assets. Assets and `run_worker_first` still require fixture qualification before that provider can claim acceptance. Users may add to and override provider settings, but dropping or renaming a required fact fails the deploy and names the fact.

The shared contract is that a deploy provider takes the required facts from the `deploy` overlay and the provider's resolved configuration, and returns the missing or mismatched facts as a `Result`. `trails deploy check` runs the same verification without deploying.

**Provisioned identity.** The Cloudflare provider derives stable per-profile resource names from resource IDs so each redeploy selects the same resources. Its implementation must qualify the provider engine's provisioning and identity behavior; provider configuration must not become a Trails-owned state store.

### Cloudflare is the first deploy provider

The Cloudflare deploy provider:

1. Seeds a user-owned `cloudflare.config.ts` once, through `trails create --deploy cloudflare` or `trails add deploy cloudflare` (mirroring `add.surface`). It also writes the Worker entry, adds `cf` as a dev dependency, gitignores `.cloudflare/`, adds a `deploy` script and runs `trails compile`. For an existing Wrangler project it runs `cf migrate` first.
2. Ships a helper the user calls inside that file. The helper reads `trails.lock`, not the topo. It fills `env` bindings, `triggers` and Durable Object exports (`worker.exports`), and routes the MCP path ahead of static assets (`assets.run_worker_first`) when the app serves assets. Reading the lock avoids loading the Trails app in the provider's configuration runtime. The helper must support that runtime without Bun-only imports. The lock round-trip check keeps the lock honest, and the deploy-time checks above verify that the resolved provider config still carries the lock's facts.
3. Leaves account IDs and Cloudflare-only settings authored in the user's file. After seeding, the file belongs to the user and is never regenerated.
4. Keeps a Wrangler path while `cf` is in beta.

Illustrative only; API names are not final:

```ts
// cloudflare.config.ts, seeded once, then user-owned
import { defineConfig } from 'cf/config';
import { fromTrailsLock } from '@ontrails/cloudflare/deploy';

export default defineConfig(({ mode }) => {
  const trails = fromTrailsLock({ profile: mode });
  return {
    worker: {
      name: 'my-app',
      entrypoint: './src/worker.ts',
      compatibilityDate: '2026-10-27',
      env: { ...trails.env },
      triggers: [...trails.triggers],
    },
  };
});
```

### Onboarding is structured, not scripted

`create` and `add deploy` return their suggested next commands as structured output (for example `cf auth login`). The CLI offers to run them on an interactive terminal. MCP clients and agents receive the same steps as data and hand sign-in to the human. CI skips interactive sign-in and supplies credentials through the provider's supported environment configuration. The trail implementation never opens a browser or shells out.

**How `trails deploy` reaches the provider engine** (decided by Matt on 2026-10-28). "Never shell out" applies to `create` and `add deploy`. The deploy trail itself declares the provider engine (`cf`) as a **resource** with a `mock` factory, so `testAll` covers the orchestration without a Cloudflare account and the dependency is visible on the contract and in the lock. If the engine is unavailable, the trail returns the remaining steps as structured next commands, the same shape onboarding uses. The process boundary belongs behind that declared resource, preserving the trail's Result contract and mockability.

An adopter deploy skill in the `trails` plugin ships in the same milestone as the Cloudflare deploy provider.

### Naming

- `deploy` is the plain word and the right one. No branded verb.
- "Deploy provider" names Cloudflare, Fly and Vercel. Config and APIs avoid bare `target`, which adapter package metadata already uses for the primitive an adapter serves.
- Role contracts are `kv`, `blob` and `queue`, next to `store`.
- `mount` narrows to cross-app composition, matching ADR-0023 and `AGENTS.md`. [TRL-1440](https://linear.app/outfitter/issue/TRL-1440) owns correcting the lexicon's older "deployment or cross-app attachment" entry.
- `trailblaze` stays reserved for a hosted runtime Trails itself would run.

## Non-goals

- **A Trails-owned IaC engine.** No plan, apply, state store or provider lifecycle code. Providers own those.
- **An Alchemy adapter now.** A later deploy provider may render the neutral facts into another engine once its integration contract is qualified.
- **Large or zero-downtime data migration.** Export, import and blob copy cover small and medium moves. Live replication is out of scope.
- **DNS, domains and provider-only features** (Durable Objects, Workflows, Containers) do not move automatically. They are recorded as target-locked facts instead.

## Non-decisions

These six topics remain open. The lock-placement topic records the later October 28 decision from [TRL-1424](https://linear.app/outfitter/issue/TRL-1424), which supersedes the draft's header-hash premise; per-entry keying remains undecided.

- The exact `deploy` overlay schema and field names beyond the shape in the ADR.
- Which packages host the `kv`, `blob` and `queue` contracts (core, or their own owner packages under ADR-0051's altitude rule).
- How profile binding selection is authored, and whether the `resource-bundles` draft is accepted, folded in or retired.
- The second deploy provider ([Fly.io](https://fly.io) and Vercel were paper-tested; neither is chosen).
- The exact internal deploy schema and keying within the settled `deploy` and `deploy.<provider>` units remain open. These are separately hashed overlay units under lock v6; overlays are excluded from `headerHash`. Keying facts by resource and trail ID is a design input, while any further per-entry subdivision remains open to the lock lane's experiments. This ADR does not accept or implement lock v6.
- Whether deploy facts ever load at runtime (ADR-0042 leaves the runtime lock question open).

## Consequences

### Positive

- **One write, many reads reaches deployment.** A resource declared once feeds the trail, the mock, the lock, the provider config and the portability check.
- **Drift between app and deploy config is caught.** The lock round-trip check keeps the lock matched to the code, and the deploy-time checks verify that the resolved provider config still holds the lock's facts.
- **Switching providers becomes mechanical for code and config** in the contract, and lock-in is visible for everything that is not. Stateful moves still need export, import, cutover and verification.
- **Secret rotation is a checklist, not an archaeology project.** The lock knows every secret name per profile.
- **Onboarding has an explicit path.** `trails create --deploy cloudflare`, then `cf auth login`, then `bun run deploy`.

### Tradeoffs

- **More core and package surface.** Role contracts for KV, blob and queue, profile binding selection, a deploy package and provider adapters are real maintenance.
- **Existing Cloudflare resources become an escape hatch.** Apps using `cloudflareKv` keep working but are marked target-locked until they move to the role contract. That needs migration guidance.
- **The neutral shape is designed with one real provider.** Paper tests against [Fly.io](https://fly.io) and Vercel reduce the risk of a Cloudflare-shaped abstraction but do not remove it.

### Risks

- **`cf` is in beta.** Its config API may change before qualification. A Wrangler path stays until it stabilizes.
- **Runtime split.** The provider's configuration runtime and Trails tooling may differ. Reading the lock instead of the topo keeps the helper runtime-light, but the helper must stay free of Bun APIs.
- **Lowest-common-denominator pressure.** Role contracts must not shrink to what every provider supports. Provider-specific capability stays reachable through target-locked resources.

## Implementation sequence

Filed in Linear on 2026-10-28 as "Deploy derives from the topo" (milestones: ADR; kv/blob/queue contracts; package and overlay; Cloudflare provider; portability), then merged the same day into lane D, [Cloudflare and deploy](https://linear.app/outfitter/project/cloudflare-and-deploy-db1adde18624): steps 1 and 3 are milestone 2 "Deploy ADR and role contracts", steps 4 and 5 are milestone 4 "@ontrails/deploy and the Cloudflare provider", and steps 6 to 8 are milestone 6 "Portability and second provider". Step 2 is lane D milestones 1 and 3 (the Cloudflare plan's M1 and M2). The ADR issue is [TRL-1438](https://linear.app/outfitter/issue/TRL-1438), the package is [TRL-1521](https://linear.app/outfitter/issue/TRL-1521), the overlay move is [TRL-1452](https://linear.app/outfitter/issue/TRL-1452), and `trails deploy` is [TRL-1535](https://linear.app/outfitter/issue/TRL-1535).

1. **Accept this ADR** and amend ADR-0000's out-of-scope line. Correct the lexicon's `mount` entry.
2. **Cloudflare `scheduled()` and widened overlay facts** (Cloudflare thread, its M1 and M2). The widened overlay facts use role names (`kv`, `blob`, `queue`) and mark existing Cloudflare-only resources as target-locked. Cron facts land in the existing `cloudflare` namespace until [TRL-1452](https://linear.app/outfitter/issue/TRL-1452) moves them to `deploy.cloudflare`; the namespace move uses ADR-0052’s existing overlay mechanism, as scoped by [TRL-1452](https://linear.app/outfitter/issue/TRL-1452). The separately hashed-unit contract remains part of the lock-v6 design in [TRL-1424](https://linear.app/outfitter/issue/TRL-1424). The schedule Warden check is not built here but in step 4, to avoid building it twice.
3. **Role-level contracts for `kv`, `blob` and `queue`**, with mocks and a shared conformance suite per role. The existing Cloudflare subpaths become bindings of these contracts.
4. **`@ontrails/deploy`** with the `deploy` overlay, profile binding selection and `trails deploy check`. Make Warden's `unmaterialized-activation-source` provider-aware.
5. **The Cloudflare deploy provider:** the lock-reading helper, `trails create --deploy cloudflare`, `trails add deploy cloudflare`, structured next commands, the freshness gate and resolved-config verification, and the adopter deploy skill. Matt chose a lighter gate for the showcase ports on 2026-10-28: they ship on the helper plus the temporary Wrangler writer (Cloudflare M2), and [TRL-1545](https://linear.app/outfitter/issue/TRL-1545) re-gates them on this step's config check, freshness gate and `create --deploy` once it lands.
6. **Secrets in the lock** and the rotation and move checklists.
7. **Store export and import trails** and blob copy.
8. **A second deploy provider** ([Fly.io](https://fly.io) or Vercel), shipped without changing the `deploy` overlay shape. That proves the neutral schema holds.

The hygiene and schedules in step 2 remain independent of this ADR's acceptance. Step 2's concrete fronts are [TRL-1446](https://linear.app/outfitter/issue/TRL-1446), [TRL-1448](https://linear.app/outfitter/issue/TRL-1448) and [TRL-1451](https://linear.app/outfitter/issue/TRL-1451) for M1; [TRL-1452](https://linear.app/outfitter/issue/TRL-1452), [TRL-1469](https://linear.app/outfitter/issue/TRL-1469), [TRL-1470](https://linear.app/outfitter/issue/TRL-1470), [TRL-1459](https://linear.app/outfitter/issue/TRL-1459), [TRL-1456](https://linear.app/outfitter/issue/TRL-1456) and [TRL-1472](https://linear.app/outfitter/issue/TRL-1472) for M2.

Each step carries its own changeset or `release:none` reason, docs, and migration notes for existing Cloudflare apps where they apply.

## References

- [ADR-0000: Core Premise](0000-core-premise.md#what-this-does-not-decide) — amended to put derive-and-orchestrate deployment in scope while preserving the hosted-runtime boundary.
- [ADR-0009: First-Class Resources](0009-first-class-resources.md) — lifecycle, resource declarations and mocks for provider engines and infrastructure.
- [ADR-0011: Schema-Driven Configuration](0011-schema-driven-config.md#collapsed-profile-model) — profiles name deployment environments.
- [ADR-0029: Adapter Extraction and Composition Around Core Contracts](0029-connector-extraction-and-the-with-packaging-model.md#non-decisions) — deploy providers specialize the adapter binding model and resolve the profile-selection direction.
- [ADR-0031: Backend-Agnostic Store Schemas](0031-backend-agnostic-store-schemas.md) — role contracts extend the separation between declarations and backend bindings.
- [ADR-0042: Core / Topography Boundary Doctrine](0042-core-topography-boundary-doctrine.md) — runtime lock consumption remains undecided.
- [ADR-0051: Package Ownership Follows Natural Altitude](0051-package-ownership-follows-natural-altitude.md) — governs the still-open role-contract package homes.
- [ADR-0052: Overlays Are the Lock's One Extension Mechanism](0052-overlays-one-extension-mechanism.md#drift-symmetry-one-collection-function) — provider facts use the shared overlay collection and drift path, without a second lock extension channel.
- [Resource Bundles draft](drafts/20260409-resource-bundles.md) — the profile-selection motivation; disposition remains open.
- [Adapter Authoring as a Paved Path draft](drafts/20260528-adapter-authoring-as-a-paved-path.md) — scaffolding and conformance path for deploy providers.
- [Deploy draft, revision 21 and October 28 amendments](https://app.notion.com/p/4061b36f46cb8184afe8e6984a60bf7d) — primary decision source, copied from the [original draft](https://claude.ai/artifact/CsHDaFgyEUwK7JF3UyH3L2).
- [Merge-friendly trails.lock](https://app.notion.com/p/4061b36f46cb8136b8c8c5c939e58027) and [TRL-1424](https://linear.app/outfitter/issue/TRL-1424) — later separately hashed neutral/provider namespace decision and remaining lock design work.
- [Deployment research](https://app.notion.com/p/4061b36f46cb819aa35ddfc75d7a732a) — provider-engine research behind the draft; implementation must qualify the supported provider versions and artifacts.
