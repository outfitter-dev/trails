<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/deploy` exports

Provider-neutral deploy facts for Trails, derived from the topo into the lock.

Every name the package exports, by import path. See the [API reference](../../api-reference.md) for the other packages, and the [package source](../../../packages/deploy) for full types.

## `@ontrails/deploy`

### `@ontrails/deploy` functions

| Name | Call | Description |
| --- | --- | --- |
| [`collectDeployResources`](../../../packages/deploy/src/derive.ts) | `collectDeployResources(graph): readonly AnyResource[]` | List every resource the running app can reach, sorted by ID. |
| [`createDeployOverlay`](../../../packages/deploy/src/overlay.ts) | `createDeployOverlay(host, options?): typeof deployOverlay` | Create the deploy overlay for an app with a described host. |
| [`deriveDeployProviderNamespace`](../../../packages/deploy/src/overlay.ts) | `deriveDeployProviderNamespace(provider): `deploy.${Provider}`` | Name the lock namespace a deploy provider owns. |
| [`deriveQueueTriggers`](../../../packages/deploy/src/derive.ts) | `deriveQueueTriggers(graph): DeployFacts['triggers']['queues']` | List the queues that activate a trail, sorted by trail then source ID. |
| [`deriveResourceRole`](../../../packages/deploy/src/derive.ts) | `deriveResourceRole(definition): DeployRole \| undefined` | Read a resource's infrastructure role from its `role` field. |
| [`deriveScheduleTriggers`](../../../packages/deploy/src/derive.ts) | `deriveScheduleTriggers(graph): DeployFacts['triggers']['schedules']` | List the schedules that activate a trail, sorted by trail then source ID. |
| [`deriveSecretNames`](../../../packages/deploy/src/derive.ts) | `deriveSecretNames(resources, declared?): DeployFacts['secrets']` | List the environment variables that must hold a secret, by resource. |

### `@ontrails/deploy` values

| Name | Kind | Description |
| --- | --- | --- |
| [`deployFactsSchema`](../../../packages/deploy/src/schema.ts) | Zod schema | Schema for the facts at `overlays.deploy` in `trails.lock`. |
| [`deployOverlay`](../../../packages/deploy/src/overlay.ts) | constant | Overlay that records what an app needs from any deploy provider. |
| [`deployRoles`](../../../packages/deploy/src/schema.ts) | constant | Infrastructure roles a deploy provider can bind. |

### `@ontrails/deploy` types

| Name | Description |
| --- | --- |
| [`DeclaredSecretNames`](../../../packages/deploy/src/derive.ts) | Secret names stated by the app, by resource ID. |
| [`DeployFacts`](../../../packages/deploy/src/schema.ts) | The provider-neutral deploy facts recorded at `overlays.deploy`. |
| [`DeployHostConfig`](../../../packages/deploy/src/overlay.ts) | What the topo cannot say about the host: how it runs, whether it serves static assets, and where MCP answers. |
| [`DeployOverlayOptions`](../../../packages/deploy/src/overlay.ts) | What the app states because the topo cannot. |
| [`DeployRole`](../../../packages/deploy/src/schema.ts) | One infrastructure role a deploy provider can bind. |
