<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/cloudflare` exports

Run Trails apps on Cloudflare Workers: HTTP, queues and schedules, with bindings for D1, KV, R2, queues and email.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../adapters/cloudflare) for full types.

## `@ontrails/cloudflare`

### `@ontrails/cloudflare` functions

| Name | Call | Description |
| --- | --- | --- |
| [`buildEnvResourceOverrides`](../../../adapters/cloudflare/src/env.ts) | `buildEnvResourceOverrides(graph, env, options?): Result<ResourceOverrideMap, Error>` | Resolve every env-bound resource declared by the topo's surface-eligible trails (including live fork-version resources) into a resource override map for one Worker env. |
| [`cloudflareD1`](../../../adapters/cloudflare/src/d1/index.ts) | `cloudflareD1(definition, options): CloudflareD1Resource<TStore>` | Author a Trails resource wrapping a Cloudflare D1 database binding. |
| [`cloudflareEmail`](../../../adapters/cloudflare/src/email/index.ts) | `cloudflareEmail(id, options): Resource<CloudflareEmailSender>` | Author a Trails resource that sends email through Cloudflare Email Service. |
| [`cloudflareKv`](../../../adapters/cloudflare/src/kv/index.ts) | `cloudflareKv(id, options): Resource<CloudflareKv>` | Author a Trails resource wrapping a Cloudflare KV namespace binding. |
| [`cloudflareQueue`](../../../adapters/cloudflare/src/queues/index.ts) | `cloudflareQueue(id, options): Resource<CloudflareQueue<Body>>` | Author a Trails resource wrapping a Cloudflare Queue producer binding. |
| [`cloudflareR2`](../../../adapters/cloudflare/src/r2/index.ts) | `cloudflareR2(id, options): Resource<CloudflareR2Bucket>` | Author a Trails resource wrapping a Cloudflare R2 bucket binding. |
| [`cloudflareRateLimit`](../../../adapters/cloudflare/src/rate-limit/index.ts) | `cloudflareRateLimit(id, options): Resource<CloudflareRateLimiter>` | Author a Trails resource wrapping a Workers Rate Limiting binding. |
| [`cloudflareSecretsStoreSecret`](../../../adapters/cloudflare/src/secrets/index.ts) | `cloudflareSecretsStoreSecret(id, options): Resource<CloudflareSecretsStoreSecret>` | Author a Trails resource wrapping a Cloudflare Secrets Store secret. |
| [`connectD1`](../../../adapters/cloudflare/src/d1/index.ts) | `connectD1(definition, binding, options?): CloudflareD1Connection<TStore>` | Connect a store definition to a D1 database binding. |
| [`createCloudflareBlobBinding`](../../../adapters/cloudflare/src/r2/binding.ts) | `createCloudflareBlobBinding(bucket, options): BlobStorage` | Bind portable blob storage to R2 with an explicit bounded stream-write bridge. |
| [`createCloudflareKvBinding`](../../../adapters/cloudflare/src/kv/binding.ts) | `createCloudflareKvBinding(namespace, options?): Kv` | Bind the portable KV contract to a classic Workers KV namespace. |
| [`createCloudflareOverlay`](../../../adapters/cloudflare/src/facts.ts) | `createCloudflareOverlay(host, options?): typeof cloudflareOverlay` | Derive deployment facts from the same host value passed to createWorkersHandler. |
| [`createCloudflareQueueBinding`](../../../adapters/cloudflare/src/queues/binding.ts) | `createCloudflareQueueBinding(native): QueueProducer<Body>` | Bind portable JSON producers to native Cloudflare Queues. |
| [`createMemoryEmailSender`](../../../adapters/cloudflare/src/email/index.ts) | `createMemoryEmailSender(): MemoryEmailSender` | Create an in-memory `CloudflareEmailSender` that accepts every message and keeps it in `sent`. |
| [`createMemoryKv`](../../../adapters/cloudflare/src/kv/index.ts) | `createMemoryKv(options?): CloudflareKv` | Create an in-memory `CloudflareKv` backed by a `Map`. |
| [`createMemoryQueue`](../../../adapters/cloudflare/src/queues/index.ts) | `createMemoryQueue(): MemoryCloudflareQueue<Body>` | Create an in-memory Queue producer binding. |
| [`createMemoryR2`](../../../adapters/cloudflare/src/r2/index.ts) | `createMemoryR2(): MemoryCloudflareR2Bucket` | Create an in-memory R2 bucket binding. |
| [`createMemoryRateLimiter`](../../../adapters/cloudflare/src/rate-limit/index.ts) | `createMemoryRateLimiter(allowed?): CloudflareRateLimiter` | Create an in-memory `CloudflareRateLimiter` that allows the first `allowed` calls for each key and never resets. |
| [`createMemorySecretsStoreSecret`](../../../adapters/cloudflare/src/secrets/index.ts) | `createMemorySecretsStoreSecret(value?): CloudflareSecretsStoreSecret` | Create an in-memory `CloudflareSecretsStoreSecret` that always answers with `value`. |
| [`createQueueHandler`](../../../adapters/cloudflare/src/queues/index.ts) | `createQueueHandler(graph, options?): CloudflareQueueHandler` | Build a Cloudflare Queues consumer handler for a topo. |
| [`createScheduledHandler`](../../../adapters/cloudflare/src/schedules/index.ts) | `createScheduledHandler(graph, options?): CloudflareScheduledHandler` | Build a Cloudflare `scheduled()` handler for a topo. |
| [`createWorkersHandler`](../../../adapters/cloudflare/src/workers/index.ts) | `createWorkersHandler(graph, options?): CloudflareWorker` | Build the `{ fetch }` Worker export for a topo. |
| [`getEnvBinding`](../../../adapters/cloudflare/src/env.ts) | `getEnvBinding(resourceDefinition): EnvBindingSpec \| undefined` | Read the env binding registered for a resource definition, if any. |
| [`r2ObjectToBlobRef`](../../../adapters/cloudflare/src/r2/index.ts) | `r2ObjectToBlobRef(object, options?): BlobRef` | Convert a fetched R2 object body into a core BlobRef. |
| [`rateLimitLayer`](../../../adapters/cloudflare/src/rate-limit/index.ts) | `rateLimitLayer(limiter, options?): Layer` | Refuse a trail with `RateLimitError` once its caller is over the limit. |
| [`registerEnvBinding`](../../../adapters/cloudflare/src/env.ts) | `registerEnvBinding(resourceDefinition, spec): void` | Register an env binding for a resource definition. |
| [`renderD1SchemaSql`](../../../adapters/cloudflare/src/d1/schema.ts) | `renderD1SchemaSql(definition, options?): string` | Render a deterministic, create-only baseline for the D1 physical storage layout, with an index for each declared `indexes` field that D1 can search. |

### `@ontrails/cloudflare` values

| Name | Kind | Description |
| --- | --- | --- |
| [`CLOUDFLARE_CRON_REALIZATION`](../../../adapters/cloudflare/src/deploy-schema.ts) | `'utc-only'` | Schedule constraint recorded in the lock: Cloudflare runs crons in UTC only. |
| [`CLOUDFLARE_CRON_UTC_ONLY`](../../../adapters/cloudflare/src/schedules/index.ts) | `'cloudflare_cron_utc_only'` | Context code on the materialization error for a non-UTC schedule. |
| [`cloudflareDeployProvider`](../../../adapters/cloudflare/src/deploy-provider/index.ts) | constant | Checks an app's deploy facts against Cloudflare Workers, and names the `cf` commands that build and ship it. |
| [`cloudflareOverlay`](../../../adapters/cloudflare/src/facts.ts) | constant | The Cloudflare adapter's `trails.lock` overlay. |
| [`workersHostConfigSchema`](../../../adapters/cloudflare/src/workers/host.ts) | Zod schema | Pure Worker host data shared by runtime routing and later overlay derivation. |

### `@ontrails/cloudflare` types

| Name | Description |
| --- | --- |
| [`BuildEnvResourceOverridesOptions`](../../../adapters/cloudflare/src/env.ts) | Options for `buildEnvResourceOverrides`. |
| [`CloudflareBlobBindingOptions`](../../../adapters/cloudflare/src/r2/binding.ts) | `maxBufferedBytes` caps the bytes held for one streamed write. |
| [`CloudflareD1AllResult`](../../../adapters/cloudflare/src/d1/index.ts) | Result shape returned by D1 prepared statement `all()`. |
| [`CloudflareD1Connection`](../../../adapters/cloudflare/src/d1/index.ts) | Connection shape returned by `connectD1`. |
| [`CloudflareD1Database`](../../../adapters/cloudflare/src/d1/index.ts) | Minimal structural shape used from a Cloudflare D1 database binding. |
| [`CloudflareD1Options`](../../../adapters/cloudflare/src/d1/index.ts) | Options for `cloudflareD1`. |
| [`CloudflareD1PreparedStatement`](../../../adapters/cloudflare/src/d1/index.ts) | Minimal structural shape used from a D1 prepared statement. |
| [`CloudflareD1Resource`](../../../adapters/cloudflare/src/d1/index.ts) | Resource shape returned by `cloudflareD1`. |
| [`CloudflareD1RunResult`](../../../adapters/cloudflare/src/d1/index.ts) | Minimal structural shape returned by D1 prepared statement `run()`. |
| [`CloudflareEmailAddress`](../../../adapters/cloudflare/src/email/index.ts) | An address, alone or with the name to show beside it. |
| [`CloudflareEmailAttachment`](../../../adapters/cloudflare/src/email/index.ts) | A file sent with a message. |
| [`CloudflareEmailMessage`](../../../adapters/cloudflare/src/email/index.ts) | One message to send. |
| [`CloudflareEmailOptions`](../../../adapters/cloudflare/src/email/index.ts) | Options for `cloudflareEmail`. |
| [`CloudflareEmailReceipt`](../../../adapters/cloudflare/src/email/index.ts) | What Cloudflare answers once it accepts a message. |
| [`CloudflareEmailSender`](../../../adapters/cloudflare/src/email/index.ts) | The client trails consume. |
| [`CloudflareKv`](../../../adapters/cloudflare/src/kv/index.ts) | The KV surface trails consume. |
| [`CloudflareKvBindingOptions`](../../../adapters/cloudflare/src/kv/binding.ts) | `binding` is the namespace's name on the Worker's `env`. |
| [`CloudflareKvListKey`](../../../adapters/cloudflare/src/kv/index.ts) | One key entry in a `CloudflareKvListResult`. |
| [`CloudflareKvListOptions`](../../../adapters/cloudflare/src/kv/index.ts) | Options accepted by `CloudflareKv.list`. |
| [`CloudflareKvListResult`](../../../adapters/cloudflare/src/kv/index.ts) | Result shape of `CloudflareKv.list`, matching the KV binding. |
| [`CloudflareKvOptions`](../../../adapters/cloudflare/src/kv/index.ts) | Options for `cloudflareKv`. |
| [`CloudflareKvPutOptions`](../../../adapters/cloudflare/src/kv/index.ts) | Options accepted by `CloudflareKv.put`. |
| [`CloudflareLockFacts`](../../../adapters/cloudflare/src/deploy-schema.ts) | The facts embedded at `overlays['deploy.cloudflare']` in `trails.lock`: one entry per env-bound resource, pairing the resource ID with its wrangler binding name, and one entry per `schedule()` source with its normalized cron and the UTC-only realization. |
| [`CloudflareOverlayOptions`](../../../adapters/cloudflare/src/facts.ts) | What the app states because the topo cannot. |
| [`CloudflareQueue`](../../../adapters/cloudflare/src/queues/index.ts) | Structural subset of a Cloudflare Queue producer binding. |
| [`CloudflareQueueBatch`](../../../adapters/cloudflare/src/queues/index.ts) | Batch of messages the Workers runtime passes to a `queue()` consumer. |
| [`CloudflareQueueHandler`](../../../adapters/cloudflare/src/queues/index.ts) | Worker `queue()` consumer function returned by `createQueueHandler`. |
| [`CloudflareQueueMessage`](../../../adapters/cloudflare/src/queues/index.ts) | One received queue message, with its delivery attempts and ack controls. |
| [`CloudflareQueueMetrics`](../../../adapters/cloudflare/src/queues/index.ts) | Backlog size and oldest message time reported by a Cloudflare Queue. |
| [`CloudflareQueueOptions`](../../../adapters/cloudflare/src/queues/index.ts) | Options for `cloudflareQueue`, including the wrangler binding to wrap. |
| [`CloudflareQueueRetryOptions`](../../../adapters/cloudflare/src/queues/index.ts) | Options for redelivering a queue message, such as how long to wait first. |
| [`CloudflareQueueSendBatchOptions`](../../../adapters/cloudflare/src/queues/index.ts) | Options that apply to every message in one `sendBatch` call. |
| [`CloudflareQueueSendOptions`](../../../adapters/cloudflare/src/queues/index.ts) | Options for sending one message, covering its content type and delivery delay. |
| [`CloudflareQueueSendRequest`](../../../adapters/cloudflare/src/queues/index.ts) | One message in a `sendBatch` call, with its own content type and delay. |
| [`CloudflareQueueSendResult`](../../../adapters/cloudflare/src/queues/index.ts) | Result of a send, carrying the queue's backlog metrics. |
| [`CloudflareQueuesContentType`](../../../adapters/cloudflare/src/queues/index.ts) | Encoding a producer can choose for a queue message body. |
| [`CloudflareR2Bucket`](../../../adapters/cloudflare/src/r2/index.ts) | Structural subset of a Cloudflare R2 bucket binding. |
| [`CloudflareR2Conditional`](../../../adapters/cloudflare/src/r2/index.ts) | Etag and upload-time conditions an object must meet for an R2 operation. |
| [`CloudflareR2GetOptions`](../../../adapters/cloudflare/src/r2/index.ts) | Options for an R2 `get`: conditions, a byte range and an encryption key. |
| [`CloudflareR2HttpMetadata`](../../../adapters/cloudflare/src/r2/index.ts) | HTTP headers stored with an R2 object, such as content type and caching. |
| [`CloudflareR2ListOptions`](../../../adapters/cloudflare/src/r2/index.ts) | Filters and paging options for listing the objects in an R2 bucket. |
| [`CloudflareR2Object`](../../../adapters/cloudflare/src/r2/index.ts) | Metadata for one stored R2 object, without its contents. |
| [`CloudflareR2ObjectBody`](../../../adapters/cloudflare/src/r2/index.ts) | Fetched R2 object with its metadata and readers for its contents. |
| [`CloudflareR2Objects`](../../../adapters/cloudflare/src/r2/index.ts) | One page of R2 list results, with a cursor when more remain. |
| [`CloudflareR2Options`](../../../adapters/cloudflare/src/r2/index.ts) | Options for `cloudflareR2`. |
| [`CloudflareR2PutBody`](../../../adapters/cloudflare/src/r2/index.ts) | Values that can be stored as an R2 object's contents. |
| [`CloudflareR2PutOptions`](../../../adapters/cloudflare/src/r2/index.ts) | Options for an R2 `put`: metadata, checksums, conditions and storage class. |
| [`CloudflareR2Range`](../../../adapters/cloudflare/src/r2/index.ts) | Byte range to read from an R2 object, by offset, length or suffix. |
| [`CloudflareR2StorageClass`](../../../adapters/cloudflare/src/r2/index.ts) | Storage tier for an R2 object: standard or infrequent access. |
| [`CloudflareRateLimitOptions`](../../../adapters/cloudflare/src/rate-limit/index.ts) | Options for `cloudflareRateLimit`. |
| [`CloudflareRateLimiter`](../../../adapters/cloudflare/src/rate-limit/index.ts) | The client `rateLimitLayer` consumes. |
| [`CloudflareScheduleFact`](../../../adapters/cloudflare/src/deploy-schema.ts) | One `schedule()` source as the lock records it. |
| [`CloudflareScheduledController`](../../../adapters/cloudflare/src/schedules/index.ts) | The `ScheduledController` the Workers runtime passes to `scheduled()`. |
| [`CloudflareScheduledHandler`](../../../adapters/cloudflare/src/schedules/index.ts) | Worker `scheduled()` function returned by `createScheduledHandler`. |
| [`CloudflareSecretsStoreSecret`](../../../adapters/cloudflare/src/secrets/index.ts) | The client trails consume. |
| [`CloudflareSecretsStoreSecretOptions`](../../../adapters/cloudflare/src/secrets/index.ts) | Options for `cloudflareSecretsStoreSecret`. |
| [`CloudflareWorker`](../../../adapters/cloudflare/src/workers/index.ts) | The Worker module export produced by `createWorkersHandler`. |
| [`ConnectD1Options`](../../../adapters/cloudflare/src/d1/index.ts) | Options for `connectD1`. |
| [`CreateMemoryKvOptions`](../../../adapters/cloudflare/src/kv/index.ts) | Options for `createMemoryKv`. |
| [`CreateQueueHandlerOptions`](../../../adapters/cloudflare/src/queues/index.ts) | Options for `createQueueHandler`: trail selection, context, layers and resources. |
| [`CreateScheduledHandlerOptions`](../../../adapters/cloudflare/src/schedules/index.ts) | Options for `createScheduledHandler`: trail selection, context, layers and resources. |
| [`CreateWorkersHandlerOptions`](../../../adapters/cloudflare/src/workers/index.ts) | Options for building a Trails Worker handler. |
| [`EnvBindingSpec`](../../../adapters/cloudflare/src/env.ts) | How a resource definition materializes from the Worker env. |
| [`MemoryCloudflareQueue`](../../../adapters/cloudflare/src/queues/index.ts) | In-memory queue that lets tests read and clear the messages sent to it. |
| [`MemoryCloudflareR2Bucket`](../../../adapters/cloudflare/src/r2/index.ts) | In-memory R2 bucket for tests, with a `clear` method to empty it. |
| [`MemoryEmailSender`](../../../adapters/cloudflare/src/email/index.ts) | An in-memory sender that keeps what it was given. |
| [`MemoryQueueMessage`](../../../adapters/cloudflare/src/queues/index.ts) | Message recorded by the in-memory queue, with the options it was sent with. |
| [`R2ObjectToBlobRefOptions`](../../../adapters/cloudflare/src/r2/index.ts) | Options for `r2ObjectToBlobRef`. |
| [`RateLimitCall`](../../../adapters/cloudflare/src/rate-limit/index.ts) | One call that `rateLimitLayer` is about to count. |
| [`RateLimitLayerOptions`](../../../adapters/cloudflare/src/rate-limit/index.ts) | Options for `rateLimitLayer`. |
| [`ResolveWorkersPermit`](../../../adapters/cloudflare/src/workers/index.ts) | Resolve a permit using request-local Worker bindings and HTTP credentials. |
| [`ResolveWorkersPermitInput`](../../../adapters/cloudflare/src/workers/index.ts) | HTTP credential candidates together with this request's Worker bindings. |
| [`WorkersEnv`](../../../adapters/cloudflare/src/env.ts) | The ambient Worker environment: bindings keyed by their wrangler-configured names. |
| [`WorkersExecutionContext`](../../../adapters/cloudflare/src/workers/index.ts) | The `ExecutionContext` shape the Workers runtime passes as the third `fetch` argument. |
| [`WorkersHostConfig`](../../../adapters/cloudflare/src/workers/host.ts) | Authored host data, independent of protocol implementation or SDK objects. |
| [`WorkersMcpContext`](../../../adapters/cloudflare/src/workers/mcp.ts) | Shared env-resolved inputs; per-request auth remains inside the MCP handler. |
| [`WorkersMcpFactory`](../../../adapters/cloudflare/src/workers/mcp.ts) | Materialize one handler per env identity using the shared resource bridge. |
| [`WorkersMcpHandler`](../../../adapters/cloudflare/src/workers/mcp.ts) | Structural Web Fetch boundary; no MCP SDK or Worker env type is required. |
| [`WorkersResourceOverrides`](../../../adapters/cloudflare/src/workers/index.ts) | Resource overrides for the Workers surface. |

## `@ontrails/cloudflare/d1`

### `@ontrails/cloudflare/d1` functions

| Name | Call | Description |
| --- | --- | --- |
| [`cloudflareD1`](../../../adapters/cloudflare/src/d1/index.ts) | `cloudflareD1(definition, options): CloudflareD1Resource<TStore>` | Author a Trails resource wrapping a Cloudflare D1 database binding. |
| [`connectD1`](../../../adapters/cloudflare/src/d1/index.ts) | `connectD1(definition, binding, options?): CloudflareD1Connection<TStore>` | Connect a store definition to a D1 database binding. |
| [`renderD1SchemaSql`](../../../adapters/cloudflare/src/d1/schema.ts) | `renderD1SchemaSql(definition, options?): string` | Render a deterministic, create-only baseline for the D1 physical storage layout, with an index for each declared `indexes` field that D1 can search. |

### `@ontrails/cloudflare/d1` types

| Name | Description |
| --- | --- |
| [`CloudflareD1AllResult`](../../../adapters/cloudflare/src/d1/index.ts) | Result shape returned by D1 prepared statement `all()`. |
| [`CloudflareD1Connection`](../../../adapters/cloudflare/src/d1/index.ts) | Connection shape returned by `connectD1`. |
| [`CloudflareD1Database`](../../../adapters/cloudflare/src/d1/index.ts) | Minimal structural shape used from a Cloudflare D1 database binding. |
| [`CloudflareD1Options`](../../../adapters/cloudflare/src/d1/index.ts) | Options for `cloudflareD1`. |
| [`CloudflareD1PreparedStatement`](../../../adapters/cloudflare/src/d1/index.ts) | Minimal structural shape used from a D1 prepared statement. |
| [`CloudflareD1Resource`](../../../adapters/cloudflare/src/d1/index.ts) | Resource shape returned by `cloudflareD1`. |
| [`CloudflareD1RunResult`](../../../adapters/cloudflare/src/d1/index.ts) | Minimal structural shape returned by D1 prepared statement `run()`. |
| [`ConnectD1Options`](../../../adapters/cloudflare/src/d1/index.ts) | Options for `connectD1`. |

## `@ontrails/cloudflare/deploy`

### `@ontrails/cloudflare/deploy` functions

| Name | Call | Description |
| --- | --- | --- |
| [`fromTrailsLock`](../../../adapters/cloudflare/src/deploy/index.ts) | `fromTrailsLock(options?): CloudflareDeployConfig` | Read deployment facts without loading the Trails runtime or rewriting config. |

### `@ontrails/cloudflare/deploy` types

| Name | Description |
| --- | --- |
| [`CloudflareDeployConfig`](../../../adapters/cloudflare/src/deploy/index.ts) | Facts rendered for insertion into a consumer-owned typed Worker config. |
| [`FromTrailsLockOptions`](../../../adapters/cloudflare/src/deploy/render.ts) | Location and deployment profile selected by the consumer's config. |

## `@ontrails/cloudflare/email`

### `@ontrails/cloudflare/email` functions

| Name | Call | Description |
| --- | --- | --- |
| [`cloudflareEmail`](../../../adapters/cloudflare/src/email/index.ts) | `cloudflareEmail(id, options): Resource<CloudflareEmailSender>` | Author a Trails resource that sends email through Cloudflare Email Service. |
| [`createMemoryEmailSender`](../../../adapters/cloudflare/src/email/index.ts) | `createMemoryEmailSender(): MemoryEmailSender` | Create an in-memory `CloudflareEmailSender` that accepts every message and keeps it in `sent`. |

### `@ontrails/cloudflare/email` types

| Name | Description |
| --- | --- |
| [`CloudflareEmailAddress`](../../../adapters/cloudflare/src/email/index.ts) | An address, alone or with the name to show beside it. |
| [`CloudflareEmailAttachment`](../../../adapters/cloudflare/src/email/index.ts) | A file sent with a message. |
| [`CloudflareEmailMessage`](../../../adapters/cloudflare/src/email/index.ts) | One message to send. |
| [`CloudflareEmailOptions`](../../../adapters/cloudflare/src/email/index.ts) | Options for `cloudflareEmail`. |
| [`CloudflareEmailReceipt`](../../../adapters/cloudflare/src/email/index.ts) | What Cloudflare answers once it accepts a message. |
| [`CloudflareEmailSender`](../../../adapters/cloudflare/src/email/index.ts) | The client trails consume. |
| [`MemoryEmailSender`](../../../adapters/cloudflare/src/email/index.ts) | An in-memory sender that keeps what it was given. |

## `@ontrails/cloudflare/kv`

### `@ontrails/cloudflare/kv` functions

| Name | Call | Description |
| --- | --- | --- |
| [`cloudflareKv`](../../../adapters/cloudflare/src/kv/index.ts) | `cloudflareKv(id, options): Resource<CloudflareKv>` | Author a Trails resource wrapping a Cloudflare KV namespace binding. |
| [`createCloudflareKvBinding`](../../../adapters/cloudflare/src/kv/binding.ts) | `createCloudflareKvBinding(namespace, options?): Kv` | Bind the portable KV contract to a classic Workers KV namespace. |
| [`createMemoryKv`](../../../adapters/cloudflare/src/kv/index.ts) | `createMemoryKv(options?): CloudflareKv` | Create an in-memory `CloudflareKv` backed by a `Map`. |

### `@ontrails/cloudflare/kv` types

| Name | Description |
| --- | --- |
| [`CloudflareKv`](../../../adapters/cloudflare/src/kv/index.ts) | The KV surface trails consume. |
| [`CloudflareKvBindingOptions`](../../../adapters/cloudflare/src/kv/binding.ts) | `binding` is the namespace's name on the Worker's `env`. |
| [`CloudflareKvListKey`](../../../adapters/cloudflare/src/kv/index.ts) | One key entry in a `CloudflareKvListResult`. |
| [`CloudflareKvListOptions`](../../../adapters/cloudflare/src/kv/index.ts) | Options accepted by `CloudflareKv.list`. |
| [`CloudflareKvListResult`](../../../adapters/cloudflare/src/kv/index.ts) | Result shape of `CloudflareKv.list`, matching the KV binding. |
| [`CloudflareKvOptions`](../../../adapters/cloudflare/src/kv/index.ts) | Options for `cloudflareKv`. |
| [`CloudflareKvPutOptions`](../../../adapters/cloudflare/src/kv/index.ts) | Options accepted by `CloudflareKv.put`. |
| [`CreateMemoryKvOptions`](../../../adapters/cloudflare/src/kv/index.ts) | Options for `createMemoryKv`. |

## `@ontrails/cloudflare/queues`

### `@ontrails/cloudflare/queues` functions

| Name | Call | Description |
| --- | --- | --- |
| [`cloudflareQueue`](../../../adapters/cloudflare/src/queues/index.ts) | `cloudflareQueue(id, options): Resource<CloudflareQueue<Body>>` | Author a Trails resource wrapping a Cloudflare Queue producer binding. |
| [`createCloudflareQueueBinding`](../../../adapters/cloudflare/src/queues/binding.ts) | `createCloudflareQueueBinding(native): QueueProducer<Body>` | Bind portable JSON producers to native Cloudflare Queues. |
| [`createMemoryQueue`](../../../adapters/cloudflare/src/queues/index.ts) | `createMemoryQueue(): MemoryCloudflareQueue<Body>` | Create an in-memory Queue producer binding. |
| [`createQueueHandler`](../../../adapters/cloudflare/src/queues/index.ts) | `createQueueHandler(graph, options?): CloudflareQueueHandler` | Build a Cloudflare Queues consumer handler for a topo. |

### `@ontrails/cloudflare/queues` types

| Name | Description |
| --- | --- |
| [`CloudflareQueue`](../../../adapters/cloudflare/src/queues/index.ts) | Structural subset of a Cloudflare Queue producer binding. |
| [`CloudflareQueueBatch`](../../../adapters/cloudflare/src/queues/index.ts) | Batch of messages the Workers runtime passes to a `queue()` consumer. |
| [`CloudflareQueueHandler`](../../../adapters/cloudflare/src/queues/index.ts) | Worker `queue()` consumer function returned by `createQueueHandler`. |
| [`CloudflareQueueMessage`](../../../adapters/cloudflare/src/queues/index.ts) | One received queue message, with its delivery attempts and ack controls. |
| [`CloudflareQueueMetrics`](../../../adapters/cloudflare/src/queues/index.ts) | Backlog size and oldest message time reported by a Cloudflare Queue. |
| [`CloudflareQueueOptions`](../../../adapters/cloudflare/src/queues/index.ts) | Options for `cloudflareQueue`, including the wrangler binding to wrap. |
| [`CloudflareQueueRetryOptions`](../../../adapters/cloudflare/src/queues/index.ts) | Options for redelivering a queue message, such as how long to wait first. |
| [`CloudflareQueueSendBatchOptions`](../../../adapters/cloudflare/src/queues/index.ts) | Options that apply to every message in one `sendBatch` call. |
| [`CloudflareQueueSendOptions`](../../../adapters/cloudflare/src/queues/index.ts) | Options for sending one message, covering its content type and delivery delay. |
| [`CloudflareQueueSendRequest`](../../../adapters/cloudflare/src/queues/index.ts) | One message in a `sendBatch` call, with its own content type and delay. |
| [`CloudflareQueueSendResult`](../../../adapters/cloudflare/src/queues/index.ts) | Result of a send, carrying the queue's backlog metrics. |
| [`CloudflareQueuesContentType`](../../../adapters/cloudflare/src/queues/index.ts) | Encoding a producer can choose for a queue message body. |
| [`CreateQueueHandlerOptions`](../../../adapters/cloudflare/src/queues/index.ts) | Options for `createQueueHandler`: trail selection, context, layers and resources. |
| [`MemoryCloudflareQueue`](../../../adapters/cloudflare/src/queues/index.ts) | In-memory queue that lets tests read and clear the messages sent to it. |
| [`MemoryQueueMessage`](../../../adapters/cloudflare/src/queues/index.ts) | Message recorded by the in-memory queue, with the options it was sent with. |

## `@ontrails/cloudflare/r2`

### `@ontrails/cloudflare/r2` functions

| Name | Call | Description |
| --- | --- | --- |
| [`cloudflareR2`](../../../adapters/cloudflare/src/r2/index.ts) | `cloudflareR2(id, options): Resource<CloudflareR2Bucket>` | Author a Trails resource wrapping a Cloudflare R2 bucket binding. |
| [`createCloudflareBlobBinding`](../../../adapters/cloudflare/src/r2/binding.ts) | `createCloudflareBlobBinding(bucket, options): BlobStorage` | Bind portable blob storage to R2 with an explicit bounded stream-write bridge. |
| [`createMemoryR2`](../../../adapters/cloudflare/src/r2/index.ts) | `createMemoryR2(): MemoryCloudflareR2Bucket` | Create an in-memory R2 bucket binding. |
| [`r2ObjectToBlobRef`](../../../adapters/cloudflare/src/r2/index.ts) | `r2ObjectToBlobRef(object, options?): BlobRef` | Convert a fetched R2 object body into a core BlobRef. |

### `@ontrails/cloudflare/r2` types

| Name | Description |
| --- | --- |
| [`CloudflareBlobBindingOptions`](../../../adapters/cloudflare/src/r2/binding.ts) | `maxBufferedBytes` caps the bytes held for one streamed write. |
| [`CloudflareR2Bucket`](../../../adapters/cloudflare/src/r2/index.ts) | Structural subset of a Cloudflare R2 bucket binding. |
| [`CloudflareR2Conditional`](../../../adapters/cloudflare/src/r2/index.ts) | Etag and upload-time conditions an object must meet for an R2 operation. |
| [`CloudflareR2GetOptions`](../../../adapters/cloudflare/src/r2/index.ts) | Options for an R2 `get`: conditions, a byte range and an encryption key. |
| [`CloudflareR2HttpMetadata`](../../../adapters/cloudflare/src/r2/index.ts) | HTTP headers stored with an R2 object, such as content type and caching. |
| [`CloudflareR2ListOptions`](../../../adapters/cloudflare/src/r2/index.ts) | Filters and paging options for listing the objects in an R2 bucket. |
| [`CloudflareR2ListedObject`](../../../adapters/cloudflare/src/r2/index.ts) | Object entry in an R2 listing. |
| [`CloudflareR2Object`](../../../adapters/cloudflare/src/r2/index.ts) | Metadata for one stored R2 object, without its contents. |
| [`CloudflareR2ObjectBody`](../../../adapters/cloudflare/src/r2/index.ts) | Fetched R2 object with its metadata and readers for its contents. |
| [`CloudflareR2Objects`](../../../adapters/cloudflare/src/r2/index.ts) | One page of R2 list results, with a cursor when more remain. |
| [`CloudflareR2Options`](../../../adapters/cloudflare/src/r2/index.ts) | Options for `cloudflareR2`. |
| [`CloudflareR2PutBody`](../../../adapters/cloudflare/src/r2/index.ts) | Values that can be stored as an R2 object's contents. |
| [`CloudflareR2PutOptions`](../../../adapters/cloudflare/src/r2/index.ts) | Options for an R2 `put`: metadata, checksums, conditions and storage class. |
| [`CloudflareR2Range`](../../../adapters/cloudflare/src/r2/index.ts) | Byte range to read from an R2 object, by offset, length or suffix. |
| [`CloudflareR2StorageClass`](../../../adapters/cloudflare/src/r2/index.ts) | Storage tier for an R2 object: standard or infrequent access. |
| [`MemoryCloudflareR2Bucket`](../../../adapters/cloudflare/src/r2/index.ts) | In-memory R2 bucket for tests, with a `clear` method to empty it. |
| [`R2ObjectToBlobRefOptions`](../../../adapters/cloudflare/src/r2/index.ts) | Options for `r2ObjectToBlobRef`. |

## `@ontrails/cloudflare/rate-limit`

### `@ontrails/cloudflare/rate-limit` functions

| Name | Call | Description |
| --- | --- | --- |
| [`cloudflareRateLimit`](../../../adapters/cloudflare/src/rate-limit/index.ts) | `cloudflareRateLimit(id, options): Resource<CloudflareRateLimiter>` | Author a Trails resource wrapping a Workers Rate Limiting binding. |
| [`createMemoryRateLimiter`](../../../adapters/cloudflare/src/rate-limit/index.ts) | `createMemoryRateLimiter(allowed?): CloudflareRateLimiter` | Create an in-memory `CloudflareRateLimiter` that allows the first `allowed` calls for each key and never resets. |
| [`rateLimitLayer`](../../../adapters/cloudflare/src/rate-limit/index.ts) | `rateLimitLayer(limiter, options?): Layer` | Refuse a trail with `RateLimitError` once its caller is over the limit. |

### `@ontrails/cloudflare/rate-limit` types

| Name | Description |
| --- | --- |
| [`CloudflareRateLimitOptions`](../../../adapters/cloudflare/src/rate-limit/index.ts) | Options for `cloudflareRateLimit`. |
| [`CloudflareRateLimiter`](../../../adapters/cloudflare/src/rate-limit/index.ts) | The client `rateLimitLayer` consumes. |
| [`RateLimitCall`](../../../adapters/cloudflare/src/rate-limit/index.ts) | One call that `rateLimitLayer` is about to count. |
| [`RateLimitLayerOptions`](../../../adapters/cloudflare/src/rate-limit/index.ts) | Options for `rateLimitLayer`. |

## `@ontrails/cloudflare/scaffold`

### `@ontrails/cloudflare/scaffold` values

| Name | Kind | Description |
| --- | --- | --- |
| [`cloudflareScaffold`](../../../adapters/cloudflare/src/scaffold/index.ts) | constant | What `trails create --deploy cloudflare` and `trails add deploy cloudflare` add to an app: the Worker entry, a `cloudflare.config.ts` the app owns, and a test that runs the Worker in Miniflare. |

## `@ontrails/cloudflare/schedules`

### `@ontrails/cloudflare/schedules` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createScheduledHandler`](../../../adapters/cloudflare/src/schedules/index.ts) | `createScheduledHandler(graph, options?): CloudflareScheduledHandler` | Build a Cloudflare `scheduled()` handler for a topo. |

### `@ontrails/cloudflare/schedules` values

| Name | Kind | Description |
| --- | --- | --- |
| [`CLOUDFLARE_CRON_UTC_ONLY`](../../../adapters/cloudflare/src/schedules/index.ts) | `'cloudflare_cron_utc_only'` | Context code on the materialization error for a non-UTC schedule. |
| [`CLOUDFLARE_CRON_WEEKDAY_UNSUPPORTED`](../../../adapters/cloudflare/src/schedules/index.ts) | `'cloudflare_cron_weekday_unsupported'` | Context code on the materialization error for a non-wildcard weekday. |

### `@ontrails/cloudflare/schedules` types

| Name | Description |
| --- | --- |
| [`CloudflareScheduledController`](../../../adapters/cloudflare/src/schedules/index.ts) | The `ScheduledController` the Workers runtime passes to `scheduled()`. |
| [`CloudflareScheduledHandler`](../../../adapters/cloudflare/src/schedules/index.ts) | Worker `scheduled()` function returned by `createScheduledHandler`. |
| [`CreateScheduledHandlerOptions`](../../../adapters/cloudflare/src/schedules/index.ts) | Options for `createScheduledHandler`: trail selection, context, layers and resources. |

## `@ontrails/cloudflare/secrets`

### `@ontrails/cloudflare/secrets` functions

| Name | Call | Description |
| --- | --- | --- |
| [`cloudflareSecretsStoreSecret`](../../../adapters/cloudflare/src/secrets/index.ts) | `cloudflareSecretsStoreSecret(id, options): Resource<CloudflareSecretsStoreSecret>` | Author a Trails resource wrapping a Cloudflare Secrets Store secret. |
| [`createMemorySecretsStoreSecret`](../../../adapters/cloudflare/src/secrets/index.ts) | `createMemorySecretsStoreSecret(value?): CloudflareSecretsStoreSecret` | Create an in-memory `CloudflareSecretsStoreSecret` that always answers with `value`. |

### `@ontrails/cloudflare/secrets` types

| Name | Description |
| --- | --- |
| [`CloudflareSecretsStoreSecret`](../../../adapters/cloudflare/src/secrets/index.ts) | The client trails consume. |
| [`CloudflareSecretsStoreSecretOptions`](../../../adapters/cloudflare/src/secrets/index.ts) | Options for `cloudflareSecretsStoreSecret`. |

## `@ontrails/cloudflare/workers`

### `@ontrails/cloudflare/workers` functions

| Name | Call | Description |
| --- | --- | --- |
| [`buildEnvResourceOverrides`](../../../adapters/cloudflare/src/env.ts) | `buildEnvResourceOverrides(graph, env, options?): Result<ResourceOverrideMap, Error>` | Resolve every env-bound resource declared by the topo's surface-eligible trails (including live fork-version resources) into a resource override map for one Worker env. |
| [`createWorkersHandler`](../../../adapters/cloudflare/src/workers/index.ts) | `createWorkersHandler(graph, options?): CloudflareWorker` | Build the `{ fetch }` Worker export for a topo. |
| [`getEnvBinding`](../../../adapters/cloudflare/src/env.ts) | `getEnvBinding(resourceDefinition): EnvBindingSpec \| undefined` | Read the env binding registered for a resource definition, if any. |
| [`registerEnvBinding`](../../../adapters/cloudflare/src/env.ts) | `registerEnvBinding(resourceDefinition, spec): void` | Register an env binding for a resource definition. |

### `@ontrails/cloudflare/workers` values

| Name | Kind | Description |
| --- | --- | --- |
| [`workersHostConfigSchema`](../../../adapters/cloudflare/src/workers/host.ts) | Zod schema | Pure Worker host data shared by runtime routing and later overlay derivation. |

### `@ontrails/cloudflare/workers` types

| Name | Description |
| --- | --- |
| [`BuildEnvResourceOverridesOptions`](../../../adapters/cloudflare/src/env.ts) | Options for `buildEnvResourceOverrides`. |
| [`CloudflareWorker`](../../../adapters/cloudflare/src/workers/index.ts) | The Worker module export produced by `createWorkersHandler`. |
| [`CreateWorkersHandlerOptions`](../../../adapters/cloudflare/src/workers/index.ts) | Options for building a Trails Worker handler. |
| [`EnvBindingSpec`](../../../adapters/cloudflare/src/env.ts) | How a resource definition materializes from the Worker env. |
| [`ResolveWorkersPermit`](../../../adapters/cloudflare/src/workers/index.ts) | Resolve a permit using request-local Worker bindings and HTTP credentials. |
| [`ResolveWorkersPermitInput`](../../../adapters/cloudflare/src/workers/index.ts) | HTTP credential candidates together with this request's Worker bindings. |
| [`WorkersEnv`](../../../adapters/cloudflare/src/env.ts) | The ambient Worker environment: bindings keyed by their wrangler-configured names. |
| [`WorkersExecutionContext`](../../../adapters/cloudflare/src/workers/index.ts) | The `ExecutionContext` shape the Workers runtime passes as the third `fetch` argument. |
| [`WorkersHostConfig`](../../../adapters/cloudflare/src/workers/host.ts) | Authored host data, independent of protocol implementation or SDK objects. |
| [`WorkersMcpContext`](../../../adapters/cloudflare/src/workers/mcp.ts) | Shared env-resolved inputs; per-request auth remains inside the MCP handler. |
| [`WorkersMcpFactory`](../../../adapters/cloudflare/src/workers/mcp.ts) | Materialize one handler per env identity using the shared resource bridge. |
| [`WorkersMcpHandler`](../../../adapters/cloudflare/src/workers/mcp.ts) | Structural Web Fetch boundary; no MCP SDK or Worker env type is required. |
| [`WorkersResourceOverrides`](../../../adapters/cloudflare/src/workers/index.ts) | Resource overrides for the Workers surface. |

## `@ontrails/cloudflare/wrangler`

### `@ontrails/cloudflare/wrangler` functions

| Name | Call | Description |
| --- | --- | --- |
| [`wranglerFromTrailsLock`](../../../adapters/cloudflare/src/wrangler/index.ts) | `wranglerFromTrailsLock(options?): WranglerLockConfig` | Read the deploy facts in `trails.lock` as Wrangler settings, for an app that cannot use `cf` yet. |

### `@ontrails/cloudflare/wrangler` types

| Name | Description |
| --- | --- |
| [`WranglerFromTrailsLockOptions`](../../../adapters/cloudflare/src/wrangler/index.ts) | Where to find the lock, and what Wrangler needs that the lock leaves out. |
| [`WranglerLockConfig`](../../../adapters/cloudflare/src/wrangler/index.ts) | The part of a `wrangler.jsonc` that comes from `trails.lock`. |
