# Architecture

Trails uses a hexagonal architecture. Core defines ports. Everything on the edges is an adapter.

## The Hexagonal Model

```text
                LEFT SIDE (inbound)
                How the world calls in
                +-----------------------+
                |  CLI (commander)      |
                |  MCP (sdk)            |
                |  HTTP (hono/workers)  |
                |  RPC (ws host)        |
                +---------+-------------+
                          |
                +---------v-------------+
                |                       |
                |    @ontrails/core     |
                |                       |
                |  entity() -> Entity   |
                |  trail() -> Trail     |
                |  signal() -> Signal   |
                |  topo() -> Topo       |
                |  Result, Errors       |
                |  execute/run pipeline |
                |                       |
                +---------+-------------+
                          |
                +---------v-------------+
                |  Config (config)      |
                |  Permits (permits)    |
                |  Store (store/drizzle)|
                |  KV (kv)              |
                |  Blob (blob)          |
                |  Producer (queue)     |
                |  Observe (observe)    |
                |  Tracing (tracing)    |
                |  LogTape (logtape)    |
                +-----------------------+
                RIGHT SIDE (outbound)
                How the framework calls out
```

The left side is where the world calls in -- CLI commands, MCP tool calls, HTTP requests. The right side is where the framework calls out -- config, auth permits, observability sinks, tracing state, and storage. Core sits in the middle and defines the contracts for both sides.

## Core Principles

**The trail is the product, not the surface.** A trail is a typed contract with a Zod schema, `Result` output, error taxonomy, examples, metadata, and an `implementation` that establishes how it runs. Trails derives surface facts from that contract, then renders CLI commands, MCP tools, HTTP endpoints, and plain TypeScript library functions for consumers.

**Drift is structurally harder than alignment.** One schema, one `Result` type, one error taxonomy. You cannot have different parameter names across surfaces because there is only one schema.

**Surfaces are peers.** No surface is privileged. CLI, MCP, HTTP, library, and the RPC surface are all equal adapters reading from the same topo. All of them ship today; the RPC surface speaks JSON-RPC 2.0 from `@ontrails/rpc` and is hosted on WebSocket first. MCP is a separate surface that shares core's error codes and data shape. Adding a surface is a `surface()` call, not an architecture change.

**Implementations are pure functions.** Input in, `Result` out. No `process.exit()`, no `console.log()`, no `req.headers`. The implementation does not know which surface invoked it. Authoring can be sync or async; runtime execution is normalized to one awaitable shape before layers and surfaces run the trail.

**The framework defines ports -- everything concrete is an adapter.** CLI framework (Commander, yargs), logging backend (LogTape, pino), storage engine, telemetry exporter -- all pluggable. The framework never imports a concrete implementation.

**The contract is machine-readable at runtime.** Topo artifacts, Wayfinder queries, compatibility survey/guide commands, and committed locks make the trail system queryable by agents, tooling, and CI.

**The roles stay separate.** Author with core. Resolve to the topography. Render with surfaces. Govern with Warden. Core remains the in-process authoring and execution boundary; Topography is the durable substrate that records TopoGraphs, hashes, diffs, lockfiles, and topo-store state; surfaces render the graph for callers; Warden turns the same graph evidence into governance.

**Entities are graph nodes; trails are executable edges.** Entities declare the domain objects the graph is about. Trails declare the typed work that moves through that graph. The topo carries both so surfaces, testing, and governance can reason about nouns and verbs from the same authored source.

## Information Architecture

Every piece of information in a Trails app has a clear ownership model. Understanding these categories is key to understanding the framework.

### Authored — new information only the developer knows

These are the creative contributions. They can't be derived because they don't exist until someone authors them.

| What you author | Why it can't be derived |
| --- | --- |
| Input and output Zod schemas | The shape of your domain data |
| Entity schemas, identities, and examples | The domain nodes your trails operate on |
| Safety properties: `intent`, `idempotent` | Behavioral assertions about intent |
| Examples (input plus expected result or error) | Concrete specifications of behavior |
| The `implementation` | The authored behavior that establishes how the trail runs |
| Trail ID (`entity.show`) | Your domain hierarchy and naming |

### Derived — mechanically derived, guaranteed correct

These are deterministic transformations from authored information. If the input exists, the output is unambiguous.

| Authored | Derived |
| --- | --- |
| Zod input schema | CLI flags (types, defaults, descriptions), MCP `inputSchema` (JSON Schema), library input schemas |
| Trail ID | Full CLI command path (`entity show`, `topo pin`, `topo pin remove`), MCP tool name (`myapp_entity_show`), library export name (`entityShow`) |
| `.describe()` on Zod fields | `--help` text, MCP tool descriptions |
| `intent: 'read'` | MCP `readOnlyHint`, HTTP GET, no CLI `--dry-run` flag |
| `intent: 'write'` / `intent: 'destroy'` | Add `--dry-run` flag on CLI when the trail supports [dry run](./resources.md#dry-run); map HTTP to POST / DELETE |
| Error taxonomy class | Exit code, HTTP status, JSON-RPC code, library error class, retryability |
| Examples | Test assertions via `testExamples()`, agent documentation |

### Enforced — constrained by the type system

These are boundaries the compiler enforces on the implementation at development time.

| Declaration | What it constrains |
| --- | --- |
| `output: z.object({...})` | Implementation return type must match the schema shape |
| `Result<T, Error>` | Implementation cannot throw — must return `Result.ok()` or `Result.err()` |
| `TrailContext` interface | Implementation receives only the fields the framework provides |
| `composes: [...]` on trails | Declares the composition graph; trail objects give typed `ctx.compose()` — warden verifies calls match |
| `composeInput: z.object({...})` | Composition-only input merged for `ctx.compose()`, invisible to public surfaces |
| `resources: [...]` on trails | Declares infrastructure dependencies; warden verifies `resource.from(ctx)` / `ctx.resource()` usage match |

### Inferred — detected by static analysis, best-effort

These are derived from implementation code itself. Useful for governance and documentation, but not compiler-guaranteed.

| Inferred                     | From                                       |
| ---------------------------- | ------------------------------------------ |
| Which trails a trail composes | `ctx.compose()` calls in the implementation |
| Error types returned | `Result.err(new XError(...))` patterns |
| TopoGraph entries and lock metadata | All of the above, canonicalized into the selected app root's `trails.lock` |

Warden uses inference to verify that declarations match actual code. The TopoGraph captures inferred information for CI governance.

### Observed — learned from runtime

Intrinsic tracing in `@ontrails/core` captures what actually happens at runtime: execution duration, error distributions, and trace context propagation. `@ontrails/observability` owns production log/trace sink contracts and built-in sinks; its `/dev` subpath owns developer-state query tooling, dev stores, and sampling helpers, while `/otel` owns the supported OTel adapter. Observations close the loop -- declarations define intent, observations verify reality.

### Overridden — when derivation doesn't fit

Any derived value can be overridden when the default is wrong for your case:

| Override | When you'd use it |
| --- | --- |
| CLI command name | Default derivation from trail ID doesn't read well |
| MCP tool name | Need to match an external convention |
| Flag description | Zod `.describe()` text doesn't read well as flag help |
| `composes` list | Lock the composition boundary tighter than the code implies |

Overrides are escape hatches. They're visible in the TopoGraph as explicit deviations from derivation. They should be rare — if you're overriding everything, the derivation rules are wrong.

**The design heuristic:** when evaluating any new feature, ask "does this require the developer to author information the framework already has?" If yes, derive it. If it genuinely can't be derived, it earns a place on the trail spec. If it can be derived but might be wrong sometimes, derive it with an override.

---

## Package Layers

### Foundation

`@ontrails/core` has one external dependency, a `zod` peer. It contains Result, error taxonomy, safe public and diagnostic error rendering, `entity()`/`trail()`/`signal()`, `topo()`, validation, patterns, redaction, branded types, guards, collections, execution pipeline utilities including `Layer`/`composeLayers()`, generic `trails-db` helpers (`openReadTrailsDb`, `ensureSubsystemSchema`, etc.), and adapter port interfaces. Persistence of the resolved topo graph (the topo-store API) lives in `@ontrails/topography` per ADR-0042.

**The test:** if you are building a surface adapter or ecosystem package, you should only need `@ontrails/core`.

### Surface Adapters (left side)

| Package | What it does | External dep |
| --- | --- | --- |
| `@ontrails/cli` | Framework-agnostic command model, flag derivation, output formatting | `@ontrails/permits`; optional `@clack/prompts` peer |
| `@ontrails/commander` | Commander adapter, `surface()` | `commander` |
| `@ontrails/mcp` | MCP tools, annotations, progress bridge, `surface()` | `@ontrails/permits`; `@modelcontextprotocol/server` peer |
| `@ontrails/rpc` | JSON-RPC 2.0 kernel: derived method table, `trails.discover`, serializable connection state; the `/websocket` subpath hosts it with `surface()` | None beyond core |
| `@ontrails/http` | HTTP routes, Web Fetch kernel, Bun-native subpath, and OpenAPI generation | `@ontrails/permits` |
| `@ontrails/tui` | Renderer-independent actions, lifecycle, reactive reads, adapter conformance, and OSC helpers | None beyond core |
| `@ontrails/vercel-tui` | TUI renderer adapter | `tui` peer |
| `@ontrails/hono` | Hono adapter, `surface()` | `hono` |
| `@ontrails/cloudflare/workers` | Worker HTTP/queue host and structural MCP factory slot with pure host data; real MCP transport integration is separate | `@ontrails/http`, core; `zod` peer |
| `@ontrails/library` | Plain TypeScript library rendering, runtime-backed package emitter, `surface()` | None beyond core |
| `@ontrails/vite` | Vite middleware adapter, `vite()` | None (node:stream only) |
| `@ontrails/client` | Typed HTTP and WebSocket clients generated from a committed app lock | `@ontrails/http`, `@ontrails/rpc`, `@ontrails/topography` |

### Infrastructure Adapters (right side)

| Package | What it does | Supporting dep |
| --- | --- | --- |
| `@ontrails/config` | Config resolution, profiles, static workspace app identity, resource config schemas, diagnostics | `@ontrails/source` for non-executing TypeScript identity parsing; `yaml` for source-preserving YAML identity validation |
| `@ontrails/permits` | Auth resource, permit model, JWT adapter, scope enforcement | None beyond core |
| `@ontrails/store` | Backend-agnostic schema-derived store definitions | None beyond core |
| `@ontrails/kv` | Provider-neutral key-value resources, isolated memory mocks, and binding conformance; `/testing` owns Bun conformance cases | `zod` peer; core resource contract |
| `@ontrails/blob` | Provider-neutral blob resources, byte/stream bodies, and binding conformance; `/testing` owns Bun conformance cases | `zod` peer; core resource contract |
| `@ontrails/queue` | Provider-neutral queue producers, recorder mocks, and binding conformance; `/testing` owns Bun conformance cases | `zod` peer; core resource contract |
| `@ontrails/deploy` | Provider-neutral deploy facts (resources by role, triggers, host shape, secret names) derived into `overlays.deploy` | Core, config; `zod` peer |
| `@ontrails/drizzle` | Drizzle SQLite adapter, typed store bindings, read-only bindings | `drizzle-orm` |
| `@ontrails/cloudflare/d1` | D1 store binding and deterministic physical SQL; Wrangler owns migrations | Native D1 binding; store contracts |
| `@ontrails/cloudflare` | Native KV/blob/queue role bindings and target-locked resources; Workers consumes the shared HTTP kernel | Core; role/http/store/zod peers |
| `@ontrails/observability` | Production log and trace sink contracts, composition, built-in sinks, `/dev` developer-state tooling, and `/otel` OTel export | None beyond core |
| `@ontrails/logtape` | Extracted LogTape adapter for Trails log records | `@logtape/logtape` |
| `@ontrails/pino` | Extracted Pino adapter for Trails log records | `pino` |

### Ecosystem

| Package | What it does |
| --- | --- |
| `@ontrails/testing` | `testAll()`, `testExamples()`, `testTrail()`, contract testing, surface harnesses |
| `@ontrails/topography` | Durable topography: TopoGraphs, semantic diffing, `trails.lock` helpers, topo-store persistence, and Wayfind graph-read query APIs over saved artifacts |
| `@ontrails/source` | Shared source-code AST parsing, walking, locations, edits, literals, and generic Trails syntax recognition |
| `@ontrails/warden` | Lint rules, drift detection, CI gating |
| `@ontrails/regrade` | Downstream migration reporting and safe rewrites |
| `@ontrails/adapter-kit` | Adapter metadata, scaffolding, and readiness checks |

### Apps

| App                | What it does                                           |
| ------------------ | ------------------------------------------------------ |
| `apps/trails`      | The `trails` CLI -- create, survey, topo/dev workflows, draft promotion, guide, warden, and operator file outlines |
| `apps/trails-demo` | Example app demonstrating the framework                |

## Dependency Graph

```text
@ontrails/core (zod)
     ^
@ontrails/cli (core, permits)
@ontrails/mcp (core, permits, @modelcontextprotocol/server)
@ontrails/http (core, permits)
@ontrails/rpc (core)
@ontrails/library (core)
@ontrails/tui (core)
@ontrails/client (core, http, rpc, topography; cli peer)
@ontrails/config (core, source, yaml)
@ontrails/permits (core)
@ontrails/store (core)
@ontrails/kv (core, zod peer; /testing uses bun:test)
@ontrails/blob (core, zod peer; /testing uses bun:test)
@ontrails/queue (core, zod peer; /testing uses bun:test)
@ontrails/deploy (core, config, zod peer)
@ontrails/drizzle (core, store, drizzle-orm)
@ontrails/observability (core)
@ontrails/testing (core, cli, http, mcp, observability, rpc)
@ontrails/topography (core, zod, adapter-kit, config, source)
@ontrails/source (oxc-parser, oxc-walker)
@ontrails/adapter-kit (core, source)
@ontrails/warden (core, topography, source, framework support packages)
@ontrails/regrade (core, source, warden)
     ^
@ontrails/commander (core, cli, observability, commander)
@ontrails/hono (core, http, hono)
@ontrails/vercel-tui (tui)
@ontrails/cloudflare (core, config; role/http/store/zod peers)
@ontrails/vite (node:stream only, no workspace deps)
@ontrails/logtape (observability, @logtape/logtape)
@ontrails/pino (observability, pino)
apps/trails (surface packages, source, regrade, topography, observability, warden)
```

Clean DAG. Core at the center. No cycles. Surface packages depend on core, and CLI, MCP, and HTTP also depend on permits. Framework adapters depend on their parent package.

## Data Flow

### Signal Fan-Out

`ctx.fire()` fans out to every registered consumer in parallel, each with its own derived context. It resolves once dispatch has started and does not wait for consumers, so code after `await ctx.fire()` cannot assume that a consumer has finished. The producer's run does wait for its pending dispatches to settle before it returns its Result. Consumer errors are collected and logged but never propagate back to the producer, so a failing consumer cannot fail the producer's own Result.

Runtime cycle suppression is intentionally narrower than Warden's static activation-cycle checks. Today the runtime looks only at signal IDs in the current fire stack. That prevents re-entrant loops like A→B→A, but it can over-suppress legitimate diamond re-fires that happen to reuse the same signal ID on a different branch. Per-path provenance is deferred post-v1; if ordering or transactional dependency matters now, model it with `ctx.compose()` instead of sibling signal sequencing.

### Request Path (CLI)

```text
CLI input ("myapp entity show --name Alpha")
  -> Commander parses args/flags
  -> CLI adapter matches to trail via CliCommand model
  -> Zod validates input against trail's schema
  -> TrailContext created (requestId, logger, abortSignal, env, cwd)
  -> Permit enforced against the trail's declared scopes
  -> Declared resources resolved into ctx
  -> Execution layers run (rate limit, telemetry)
  -> implementation(validatedInput, ctx) entered
  -> Result returned
  -> Execution layers post-process
  -> Result mapped to exit code + stdout output
```

### The Same Trail on MCP

```text
MCP tool call ({ name: "myapp_entity_show", arguments: { name: "Alpha" } })
  -> MCP adapter matches to trail
  -> Zod validates input
  -> TrailContext created
  -> Declared resources resolved into ctx
  -> Same implementation(validatedInput, ctx) entered
  -> Same Result returned
  -> Result mapped to MCP tool response
```

### The Same Trail on HTTP

```text
HTTP request (GET /entity/show?name=Alpha)
  -> Hono or Bun matches route derived from trail ID
  -> Shared Web Fetch kernel parses the request
  -> Zod validates input (query params for GET, JSON body for POST/DELETE)
  -> TrailContext created
  -> Declared resources resolved into ctx
  -> Same implementation(validatedInput, ctx) entered
  -> Same Result returned
  -> Result mapped to JSON response with status code from error taxonomy
```

The runnable trail is identical. Only the edges change.

### Headless Execution via `run()`

`run()` is the headless path -- no surface adapter needed:

```text
run(topo, 'entity.show', { name: 'Alpha' }, options?)
  -> topo.get(id) looks up the trail
  -> executeTrail(trail, rawInput, options) runs the shared pipeline
  -> Result returned, never throws
```

This is useful for server-side composition, background workers, and test harnesses that need to invoke trails by ID without opening a surface.

### The Shared `executeTrail()` Pipeline

All surfaces -- CLI, MCP, HTTP, RPC, library, and `run()` -- delegate to the same `executeTrail()` function in `@ontrails/core`:

```text
executeTrail(trail, rawInput, options?)
  -> Zod validates rawInput against trail's input schema
  -> TrailContext resolved from options/createContext
  -> Permit enforced against trail.permit
  -> Declared resources resolved into ctx (dry-run instances on a dry run)
  -> Layers wrapped: topo, surface, trail, then execution
  -> implementation(validatedInput, ctx) entered; detours recover matching errors
  -> Output validated when the trail declares an output schema
  -> Pending signal dispatches settled
  -> Result returned
```

This guarantees consistent validation, layer ordering, and error handling regardless of which surface initiated the call.

## Error Taxonomy

The current taxonomy is generated from the `errorClasses` owner registry and category code maps in `@ontrails/core`. [Results and errors](./concepts/results-and-errors.md) explains how to choose a class, recover with a detour and read a failure on each surface.

<!-- error-taxonomy:start -->
<!-- GENERATED: in the Trails repository, run `bun run error-taxonomy:sync`; check with `bun run error-taxonomy:check`. Variant: category. -->

| Category | CLI Exit | HTTP | JSON-RPC | Retryable | Fixed Classes |
| --- | --- | --- | --- | --- | --- |
| `validation` | 1 | 400 | -32602 | No | `ValidationError`, `AmbiguousError` |
| `not_found` | 2 | 404 | -32001 | No | `NotFoundError`, `VersionNotSupportedError` |
| `conflict` | 3 | 409 | -32603 | No | `AlreadyExistsError`, `ConflictError` |
| `permission` | 4 | 403 | -32600 | No | `PermissionError`, `PermitError` |
| `timeout` | 5 | 504 | -32603 | Yes | `TimeoutError` |
| `rate_limit` | 6 | 429 | -32603 | Yes | `RateLimitError` |
| `network` | 7 | 502 | -32603 | Yes | `NetworkError` |
| `shift` | 10 | 503 | -32603 | Yes | `WorkspaceShiftError` |
| `internal` | 8 | 500 | -32603 | No | `AssertionError`, `InternalError`, `DerivationError`, `RecoverableCompletionError` |
| `auth` | 9 | 401 | -32600 | No | `AuthError` |
| `cancelled` | 130 | 499 | -32603 | No | `CancelledError` |

Dynamic classes:

- `RetryExhaustedError` inherits category and surface codes from its wrapped `TrailsError`; retryable is always No.
<!-- error-taxonomy:end -->

All extend `TrailsError` (direct class inheritance). Pattern matching uses `instanceof` or `error.category`.

## Runtime Strategy

**Trails is Bun-native. Surfaces are universally consumable.**

All packages use Bun APIs where they improve the developer experience: `Bun.file()` for I/O, `Bun.Glob` for discovery, `Bun.randomUUIDv7()` for IDs, `Bun.CryptoHasher` for hashing, `bun:sqlite` for storage.

The surfaces Trails produces (CLI commands, MCP tools, HTTP endpoints) are protocol-based. Consumers interact via standard protocols -- they don't need Bun. A Node project can add Trails by installing Bun alongside Node. Bun runs Node code, so everything coexists.
