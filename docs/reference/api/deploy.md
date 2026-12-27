<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/deploy` exports

Provider-neutral deploy facts for Trails, derived from the topo into `trails.lock`.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/deploy) for full types.

## `@ontrails/deploy`

### `@ontrails/deploy` functions

| Name | Call | Description |
| --- | --- | --- |
| [`checkDeployTriggers`](../../../packages/deploy/src/provider.ts) | `checkDeployTriggers(graph, overlays): Result<readonly DeployTriggerFinding[], Error>` | Ask every deploy provider in an app's overlays which triggers it cannot run. |
| [`collectDeployResources`](../../../packages/deploy/src/derive.ts) | `collectDeployResources(graph): readonly AnyResource[]` | List every resource the running app can reach, sorted by ID. |
| [`createDeployOverlay`](../../../packages/deploy/src/overlay.ts) | `createDeployOverlay(host, options?): typeof deployOverlay` | Create the deploy overlay for an app with a described host. |
| [`deriveDeployProviderNamespace`](../../../packages/deploy/src/overlay.ts) | `deriveDeployProviderNamespace(provider): `deploy.${Provider}`` | Name the lock namespace a deploy provider owns. |
| [`deriveQueueTriggers`](../../../packages/deploy/src/derive.ts) | `deriveQueueTriggers(graph): DeployFacts['triggers']['queues']` | List the queues that activate a trail, sorted by trail then source ID. |
| [`deriveResourceRole`](../../../packages/deploy/src/derive.ts) | `deriveResourceRole(definition): DeployRole \| undefined` | Read a resource's infrastructure role from its `role` field. |
| [`deriveScheduleTriggers`](../../../packages/deploy/src/derive.ts) | `deriveScheduleTriggers(graph): DeployFacts['triggers']['schedules']` | List the schedules that activate a trail, sorted by trail then source ID. |
| [`deriveSecretNames`](../../../packages/deploy/src/derive.ts) | `deriveSecretNames(resources, declared?): DeployFacts['secrets']` | List the environment variables that must hold a secret, by resource. |
| [`resolveDeployProvider`](../../../packages/deploy/src/provider.ts) | `resolveDeployProvider(graph, overlays, id?): Result<ResolvedDeployProvider, Error>` | Pick a deploy provider from an app's overlays and derive the facts it needs. |

### `@ontrails/deploy` values

| Name | Kind | Description |
| --- | --- | --- |
| [`deployFactsSchema`](../../../packages/deploy/src/schema.ts) | Zod schema | Schema for the facts at `overlays.deploy` in `trails.lock`. |
| [`deployFindingSchema`](../../../packages/deploy/src/provider.ts) | Zod schema | Schema for one thing a deploy check has to say about a fact in the lock. |
| [`deployOverlay`](../../../packages/deploy/src/overlay.ts) | constant | Overlay that records what an app needs from any deploy provider. |
| [`deployRoles`](../../../packages/deploy/src/schema.ts) | constant | Infrastructure roles a deploy provider can bind. |

### `@ontrails/deploy` types

| Name | Description |
| --- | --- |
| [`DeclaredSecretNames`](../../../packages/deploy/src/derive.ts) | Secret names stated by the app, by resource ID. |
| [`DeployEngineArgs`](../../../packages/deploy/src/provider.ts) | Arguments for a provider's engine, without the program name. |
| [`DeployFacts`](../../../packages/deploy/src/schema.ts) | The provider-neutral deploy facts recorded at `overlays.deploy`. |
| [`DeployFinding`](../../../packages/deploy/src/provider.ts) | One thing a deploy check has to say about a fact in the lock. |
| [`DeployHostConfig`](../../../packages/deploy/src/overlay.ts) | What the topo cannot say about the host: how it runs, whether it serves static assets, and where MCP answers. |
| [`DeployOutputReader`](../../../packages/deploy/src/provider.ts) | Read access to the files a provider's build wrote, relative to the app root. |
| [`DeployOverlayOptions`](../../../packages/deploy/src/overlay.ts) | What the app states because the topo cannot. |
| [`DeployProvider`](../../../packages/deploy/src/provider.ts) | What a deploy provider implements so Trails can check an app against it and ship it. |
| [`DeployProviderEngine`](../../../packages/deploy/src/provider.ts) | The provider's own command-line tool, which builds and ships the app. |
| [`DeployProviderFacts`](../../../packages/deploy/src/provider.ts) | The facts a provider checks, both read from the same topo. |
| [`DeployProviderOverlay`](../../../packages/deploy/src/provider.ts) | An overlay that also carries the provider that understands its facts. |
| [`DeployRole`](../../../packages/deploy/src/schema.ts) | One infrastructure role a deploy provider can bind. |
| [`DeployScaffold`](../../../packages/deploy/src/scaffold.ts) | What a deploy provider adds to an app so that `trails deploy` can ship it. |
| [`DeployScaffoldApp`](../../../packages/deploy/src/scaffold.ts) | What an app tells a deploy provider about itself. |
| [`DeployScaffoldMigration`](../../../packages/deploy/src/scaffold.ts) | How a provider's tool converts an app set up for an older tool. |
| [`DeployScaffoldPart`](../../../packages/deploy/src/scaffold.ts) | Files and packages, with file paths relative to the app root. |
| [`DeployTriggerFinding`](../../../packages/deploy/src/provider.ts) | Something a provider said about one trigger of an app. |
| [`DeployVerification`](../../../packages/deploy/src/provider.ts) | What a provider learned from its built output. |
| [`ResolvedDeployProvider`](../../../packages/deploy/src/provider.ts) | A provider together with the facts it needs. |
