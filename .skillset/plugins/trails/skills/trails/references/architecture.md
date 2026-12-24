# Trails Architecture

## Hexagonal Model

Core defines ports. Everything on the edges is an adapter.

```text
            LEFT SIDE (inbound)             RIGHT SIDE (outbound)
            How the world calls in          How the framework calls out
            +--------------------+          +--------------------+
            |  CLI (commander)   |          |  Resources (core)  |
            |  MCP (mcp)         |          |  Config (config)   |
            |  HTTP (hono/bun)   |          |  Permits (permits) |
            |  Library           |          |  Observability     |
            |  RPC (ws host)     |          |  (observability)   |
            |                    |          |  Store (store)     |
            |                    |          |  Drizzle (drizzle) |
            |                    |          |  LogTape/Pino      |
            +---------+----------+          +---------+----------+
                      |                               |
                      +-------> @ontrails/core <------+
                                trail() signal()
                                entity()
                                resource() topo()
                                Result Errors Layers
```

**Core principles:**

- The trail is the product, not the surface. Surfaces are renderings.
- Drift is structurally harder than alignment — one schema, one Result type, one error taxonomy.
- Surfaces are peers. CLI, MCP, HTTP, and library ship today. Adding a surface is a `surface()` call.
- Implementations are surface-agnostic authored implementations: input in, `Result` out.
- The contract is machine-readable at runtime via each lock-owning app's root `trails.lock`, Wayfinder, and compatibility survey/guide commands.

## Information Architecture

Every piece of information has a clear ownership model.

### Authored — new information only the developer knows

| What you author | Why |
|----------------|-----|
| Input/output Zod schemas | The shape of your domain |
| Intent and flags: `intent`, `idempotent` | Behavioral assertions |
| Examples (input + expected result or error) | Concrete specifications |
| The `implementation` | Authored behavior that establishes how the trail runs |
| Trail ID (`entity.show`) | Your domain hierarchy |

### Derived — mechanically produced, guaranteed correct

| Authored | Derived |
|----------|---------|
| Zod input schema | CLI flags, MCP `inputSchema` (JSON Schema), library input schemas |
| Trail ID | CLI command path (`entity show`), MCP tool name (`app_entity_show`), library export name (`entityShow`) |
| `.describe()` on Zod fields | `--help` text, MCP descriptions |
| `intent: 'read'` | MCP `readOnlyHint`, HTTP GET |
| `intent: 'destroy'` | `--dry-run` flag on CLI when the trail supports it, MCP `destructiveHint`, HTTP DELETE |
| Error taxonomy class | Exit code, HTTP status, JSON-RPC code, library error class, retryability |
| Examples | Test assertions via `testExamples()`, agent documentation |

### Enforced — constrained by the type system

| Declaration | Constrains |
|------------|-----------|
| `output: z.object({...})` | Implementation return type must match |
| `Result<T, Error>` | Cannot throw — must return `Result.ok()` or `Result.err()` |
| `TrailContext` interface | Implementation receives only framework-provided fields |
| `composes: [...]` on trail | Warden verifies `ctx.compose()` calls match |
| `resources: [...]` on trail | Warden verifies `resource.from(ctx)` / `ctx.resource()` calls match |

### Inferred — detected by static analysis, best-effort

| Inferred | From |
|----------|------|
| Which trails a trail composes | `ctx.compose()` calls in the implementation function |
| Error types returned | `Result.err(new XError(...))` patterns |
| TopoGraph entries and lock hash | All established trails, resources, signals, entities, examples, and derived fields, canonicalized into the lock-owning app's root `trails.lock` |

Warden uses inference to verify declarations match actual code. Topography captures each resolved app `TopoGraph`, semantic diff, and app-root `trails.lock` artifact for CI governance. From a configured workspace root, use `trails compile --app <id>` for one app, `trails validate --app <id>` for one app, or bare `trails validate` for the complete configured set. Bare compile and validate remain app-local from a standalone or configured app root. A configured workspace never owns an aggregate root lock. `trails topo` is for topo-store history and pin management.

Wayfinder is the first agent navigation move over those saved artifacts. For graph questions, start with `trails wayfind --overview --root-dir . --json`, then use target selectors, population filters, contract, dependency, impact, map, outline, or diff views before reconstructing topo facts with raw source search. Use `trails schema <command...>` when you need accepted CLI routes, aliases, flags, and schemas for an operator command. Source reads remain the right fallback for stale or missing artifacts and implementation details Topography does not derive.

## Package Layout

### Foundation

`@ontrails/core` — only external dependency is `zod`. Contains Result, error taxonomy, `entity()`/`trail()`/`signal()`, `topo()`, validation, layers, adapter port interfaces, `executeTrail()` (the shared pipeline), and `run()` (headless execution by trail ID).

### Surface Adapters (left side)

| Package | Purpose | External dep |
|---------|---------|-------------|
| `@ontrails/cli` | Command model, flag derivation, output formatting | None beyond Trails packages |
| `@ontrails/commander` | Commander adapter, `surface()` | `commander` |
| `@ontrails/mcp` | MCP tools, annotations, progress bridge, `surface()` | `@modelcontextprotocol/server` |
| `@ontrails/http` | HTTP routes, Web Fetch kernel, Bun-native subpath, OpenAPI generation | None beyond Trails packages |
| `@ontrails/hono` | Hono adapter, `surface()` | `hono` |
| `@ontrails/library` | Plain TypeScript library rendering, runtime-backed package emitter, `surface()` | None beyond core |
| `@ontrails/rpc` | JSON-RPC 2.0 kernel, Bun WebSocket host | None beyond core |
| `@ontrails/tui` | Terminal interface rendering | None beyond core |
| `@ontrails/vercel-tui` | Vercel TUI adapter for `@ontrails/tui` | `tui` |
| `@ontrails/vite` | Vite dev server adapter | None (node:stream only) |

### Infrastructure Adapters (right side)

| Package | Purpose | External dep |
|---------|---------|-------------|
| `@ontrails/config` | Config resolution, profiles, resource config schemas, diagnostics | `yaml` |
| `@ontrails/permits` | Auth layer, permit model, JWT adapter, scope enforcement | None beyond core |
| `@ontrails/store` | Backend-agnostic schema-derived store definitions | None beyond core |
| `@ontrails/drizzle` | Drizzle SQLite adapter, typed store bindings, read-only bindings | `drizzle-orm` |
| `@ontrails/kv`, `@ontrails/blob`, `@ontrails/queue` | Provider-neutral resources with memory mocks | None beyond core |
| `@ontrails/cloudflare` | Cloudflare Workers bindings and hosting | `cf` |
| `@ontrails/observability` | Log and trace sink contracts, sink composition, built-in sinks, trace rendering, `/dev` SQLite state/query trails, and `/otel` export | None beyond core |
| `@ontrails/logtape` | Extracted LogTape adapter for Trails log records | `@logtape/logtape` |
| `@ontrails/pino` | Extracted Pino adapter for Trails log records | `pino` |

### Ecosystem

| Package | Purpose |
|---------|---------|
| `@ontrails/testing` | `testAll()`, `testExamples()`, `testTrail()`, contract testing, opt-in surface harness subpaths |
| `@ontrails/topography` | TopoGraphs, semantic diffing, `trails.lock` helpers, topo-store persistence, Wayfind graph-read query APIs |
| `@ontrails/warden` | Lint rules, drift detection, CI gating |
| `@ontrails/client` | Typed HTTP and WebSocket calls to another Trails app from its committed lock |
| `@ontrails/regrade` | Downstream migration reporting and safe rewrites |
| `@ontrails/source`, `@ontrails/adapter-kit` | Source parsing and adapter authoring helpers |

### Dependency graph

```text
@ontrails/core (zod)
  <- @ontrails/cli (core, permits)
  <- @ontrails/mcp (core, permits, @modelcontextprotocol/server)
  <- @ontrails/http (core, permits)
  <- @ontrails/library (core)
  <- @ontrails/rpc (core)
  <- @ontrails/config (core, source, yaml)
  <- @ontrails/permits (core)
  <- @ontrails/observability (core)
  <- @ontrails/store (core)
  <- @ontrails/drizzle (core, store, drizzle-orm)
  <- @ontrails/testing (core, observability; optional cli/established/http/mcp/rpc/surface-parity subpaths)
  <- @ontrails/topography (core, zod, adapter-kit, config, source)
     <- @ontrails/warden (core, topography, adapter-kit, cli, config, permits, source, store)
     <- @ontrails/client (core, http, rpc, topography)
  <- @ontrails/commander (cli, commander)
  <- @ontrails/hono (http, hono)
  <- @ontrails/vite (node:stream only)
  <- @ontrails/logtape (observability, @logtape/logtape)
  <- @ontrails/pino (observability, pino)
```

## Data Flow

### Shared Execution Pipeline

All surfaces delegate to `executeTrail(trail, rawInput, options)` from `@ontrails/core`. It is the single runtime path for validation, context setup, layers, and the trail implementation:

```text
executeTrail(trail, rawInput, options)
  -> Zod validates input against trail's schema  -> Result.err(ValidationError) on failure
  -> TrailContext created (requestId, logger, abortSignal)
  -> Resources resolved (create singletons or retrieve cached)
  -> Layers composed around the implementation (layers can access resources)
  -> implementation(validatedInput, ctx) entered
  -> Result returned (never throws)
```

Surfaces only differ in how they parse inbound requests and map Results to their response format.

### CLI Request Path

```text
CLI input ("myapp entity show --name Alpha")
  -> Commander parses args/flags
  -> CLI adapter matches trail via CliCommand model
  -> Delegates to executeTrail(trail, parsedInput, { layers, ... })
  -> Result mapped to exit code + stdout
```

### MCP Request Path

```text
MCP tool call ({ name: "myapp_entity_show", arguments: { name: "Alpha" } })
  -> MCP adapter matches trail
  -> Delegates to executeTrail(trail, args, { layers, signal, ... })
  -> Result mapped to MCP tool response (content[], isError)
```

### HTTP Request Path

```text
HTTP request (GET /entity/show?name=Alpha)
  -> Hono or Bun-native surface matches route derived from trail ID
  -> Parses input (query params for GET, JSON body for POST/DELETE)
  -> Delegates to executeTrail(trail, parsedInput, { layers, ... })
  -> Result mapped to JSON response with status code from error taxonomy
```

### Headless Execution (no surface)

`run(topo, id, input, options)` from `@ontrails/core` is the "no-surface" path. It resolves a trail by ID from the topo, then delegates to `executeTrail`. Returns `Result.err(NotFoundError)` if the ID is not registered.

```text
run(myTopo, 'entity.show', { name: 'Alpha' })
  -> Resolves trail from topo by ID
  -> Delegates to executeTrail(trail, input, options)
  -> Result returned
```

The implemented trail contract is identical across all paths. Only the edges change.

## Error Taxonomy

18 fixed-category error classes across 11 categories, plus the dynamic `RetryExhaustedError` wrapper. All extend `TrailsError`. Pattern match with `instanceof` or `error.category`.

| Category | Exit | HTTP | Retryable | Classes |
|----------|------|------|-----------|---------|
| `validation` | 1 | 400 | No | `ValidationError`, `AmbiguousError` |
| `not_found` | 2 | 404 | No | `NotFoundError`, `VersionNotSupportedError` |
| `conflict` | 3 | 409 | No | `AlreadyExistsError`, `ConflictError` |
| `permission` | 4 | 403 | No | `PermissionError`, `PermitError` |
| `timeout` | 5 | 504 | Yes | `TimeoutError` |
| `rate_limit` | 6 | 429 | Yes | `RateLimitError` |
| `network` | 7 | 502 | Yes | `NetworkError` |
| `internal` | 8 | 500 | No | `InternalError`, `DerivationError`, `RecoverableCompletionError`, `AssertionError` |
| `auth` | 9 | 401 | No | `AuthError` |
| `shift` | 10 | 503 | Yes | `WorkspaceShiftError` |
| `cancelled` | 130 | 499 | No | `CancelledError` |

`RetryExhaustedError` wraps another `TrailsError`, inherits the wrapped error's category for surface mappings, and always reports `retryable: false`.

Use the most specific `TrailsError` subclass available. The error category determines exit code, HTTP status, JSON-RPC code, and retryability across all surfaces automatically.
