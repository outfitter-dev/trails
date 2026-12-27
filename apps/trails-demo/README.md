# trails-demo

A complete working application built with the Trails framework. It demonstrates the core concepts: trails, composition via `composes`, a first-class resource, a schema-derived store, signals, examples, permits, idempotent upsert, and surface entrypoints on CLI, MCP, and HTTP.

## What this app does

Entity management -- a small CRUD + search system with enough depth to exercise composition, error handling, and progressive assertion.

| Trail | Description | Intent / Metadata |
| --- | --- | --- |
| `entity.show` | Show an entity by name | `intent: 'read'` |
| `entity.add` | Create a new entity | `intent: 'write'` |
| `entity.delete` | Delete an entity by name | `intent: 'destroy'` |
| `entity.list` | List entities with optional type filter | `intent: 'read'` |
| `search` | Full-text search across entities | `intent: 'read'` |
| `entity.onboard` | Composition: create + verify searchable | `composes: ['entity.add', 'search']` |
| `demo.upsert` | Idempotent key-value store example | `idempotent: true` |
| `entity.notify-updated` | Log a notification when `entity.updated` fires | `on: ['entity.updated']` |

Every trail that is not a read requires a permit with the `entity:write` scope.

Plus one domain signal: `entity.updated` (fired by `entity.add` and `entity.delete`). The store resource also registers scoped change signals such as `demo.entity-store:entities.created`.

Plus two resources: `demo.entity-store` (a Drizzle-backed in-memory entity store derived from a root `store(...)` definition) and `demo.notification-store` (used by `entity.notify-updated`). The entity store starts with `Alpha`, `Beta` and `Gamma` in each process, so changes do not persist between CLI commands.

## Running the CLI

```bash
# Show an entity
bun run bin/demo.ts entity show --name Alpha

# List all entities
bun run bin/demo.ts entity list

# List by type
bun run bin/demo.ts entity list --type concept

# Search
bun run bin/demo.ts search --query Alpha
```

The other trails need the `entity:write` scope. Run them with the Trails CLI from this directory, which also needs `trails:run`:

```bash
PERMIT='{"actors":[],"id":"local-dev","scopes":["trails:run","entity:write"]}'

# Add an entity
trails run entity.add '{"name":"Delta","type":"tool","tags":["automation"]}' --permit "$PERMIT"

# Delete an entity
trails run entity.delete '{"name":"Alpha"}' --permit "$PERMIT"

# Onboard (composes: add + verify searchable)
trails run entity.onboard '{"name":"Epsilon","type":"pattern"}' --permit "$PERMIT"
```

## Running the HTTP server

```bash
DEMO_TOKEN=local-demo bun run http
```

This starts a Hono-based HTTP server on `127.0.0.1:3000`. Reads are public. Trails that declare a permit need the token as a bearer credential; without `DEMO_TOKEN`, the server prints a random one at startup. Routes are derived from trail IDs, verbs from intent:

```bash
# Read trail (GET)
curl http://localhost:3000/entity/show?name=Alpha

# Write trail (POST)
curl -X POST http://localhost:3000/entity/add -H 'Authorization: Bearer local-demo' -H 'Content-Type: application/json' -d '{"name":"Delta","type":"pattern"}'

# Destructive trail (DELETE)
curl -X DELETE http://localhost:3000/entity/delete -H 'Authorization: Bearer local-demo' -H 'Content-Type: application/json' -d '{"name":"Beta"}'

# Idempotent upsert (POST — repeating produces the same result)
curl -X POST http://localhost:3000/demo/upsert -H 'Authorization: Bearer local-demo' -H 'Content-Type: application/json' -d '{"key":"theme","value":"dark"}'
```

## Running the MCP server

```bash
bun run src/mcp.ts
```

This exposes MCP tools: `demo_entity_show`, `demo_entity_add`, `demo_entity_delete`, `demo_entity_list`, `demo_search`, `demo_entity_onboard`, `demo_demo_upsert`. The write and destroy tools require the `entity:write` scope.

## Running the RPC server

```bash
echo '{"jsonrpc":"2.0","id":1,"method":"entity.show","params":{"name":"Alpha"}}' | bun run src/rpc.ts
```

This serves JSON-RPC 2.0 on standard input and output, one message per line. A trail ID is the method name. To call a write trail, state a permit when you start it: `bun run src/rpc.ts --permit '{"id":"demo","scopes":["entity:write"]}'`.

## Understanding the code

### Trail definition: `entity.show`

```typescript
import { entityStoreResource } from './src/resources/entity-store.js';

export const show = trail('entity.show', {
  description: 'Show an entity by name',
  input: z.object({ name: z.string() }),
  output: entitySchema,
  intent: 'read',
  resources: [entityStoreResource],
  examples: [
    {
      name: 'Show entity by name',
      input: { name: 'Alpha' },
    },
    {
      name: 'Entity not found',
      input: { name: 'nonexistent' },
      error: 'NotFoundError',
    },
  ],
  implementation: async (input, ctx) => {
    const store = entityStoreResource.from(ctx);
    const entity = await store.entities.get(input.name);
    return entity
      ? Result.ok(entity)
      : Result.err(new NotFoundError(`Entity "${input.name}" not found`));
  },
});
```

Key concepts:

- **`input` / `output`**: Zod schemas define the contract. Validated at the boundary, trusted internally.
- **`intent`**: Safety property. On HTTP, it selects the verb. On MCP, `'read'` sets `readOnlyHint`, `'destroy'` sets `destructiveHint`.
- **`examples`**: Agent-facing documentation that doubles as tests. Full-match examples assert exact output. Error examples assert the error class name. Schema-only examples (no `expected` or `error`) just validate the output matches the schema.

### Composition: `entity.onboard`

```typescript
export const onboard = trail('entity.onboard', {
  composes: ['entity.add', 'search'],
  input: z.object({ name: z.string(), type: z.string() }),
  output: z.object({ searchable: z.boolean() }),
  implementation: async (input, ctx) => {
    const added = await ctx.compose('entity.add', input);
    if (added.isErr()) return added;
    const searched = await ctx.compose('search', { query: input.name });
    return Result.ok({ searchable: searched.isOk() });
  },
});
```

- **`composes`** declares which trails this trail composes.
- **`ctx.compose()`** invokes another trail by ID, maintaining the execution context.

## Testing

### The one-liner

```typescript
import { testAll } from '@ontrails/testing';
import { graph } from './src/app.js';
import {
  createMockEntityStore,
  entityStoreResource,
} from './src/resources/entity-store.js';

testAll(graph, () => ({
  resources: {
    [entityStoreResource.id]: createMockEntityStore(),
  },
}));
```

`testAll` runs the full contract suite in one call:

1. **`validateTopo`** -- structural validation (composed targets exist, declarations are consistent).
2. **`testExamples`** -- progressive assertion over every trail example.
3. **`testContracts`** -- output schema verification for every success example.
4. **`testDetours`** -- detours expose real `on` / `recover` contracts and non-shadowed ordering.

Pass a factory function (not a plain object) when your explicit resource overrides contain mutable state like an in-memory SQLite store, so each test gets a fresh copy.

### Progressive assertion

- **Full-match examples** (`expected` field): assert exact output equality.
- **Error examples** (`error` field): assert the result is an error of the named class.
- **Schema-only examples** (neither field): assert the result is ok and matches the output schema.

### Custom scenarios

```typescript
import { createStore } from './src/store.js';
import { testTrail } from '@ontrails/testing';
import { entityStoreResource } from './src/resources/entity-store.js';

testTrail(
  show,
  [
    {
      description: 'Case sensitivity',
      input: { name: 'alpha' },
      expectErr: NotFoundError,
    },
  ],
  {
    extensions: {
      [entityStoreResource.id]: createStore([
        { name: 'Alpha', tags: ['core'], type: 'concept' },
      ]),
    },
  }
);
```

## Adding a new trail

To add `entity.update`:

1. Define the trail in `src/trails/entity.ts`. Add `resources: [entityStoreResource]` when the implementation uses the store:

   ```typescript
   export const update = trail('entity.update', {
     description: 'Update an existing entity',
     input: z.object({
       name: z.string(),
       tags: z.array(z.string()),
     }),
     output: entitySchema,
     intent: 'write',
     permit: { scopes: ['entity:write'] },
     resources: [entityStoreResource],
     examples: [
       { name: 'Update tags', input: { name: 'Alpha', tags: ['updated'] } },
     ],
     implementation: async (input, ctx) => {
       const store = entityStoreResource.from(ctx);
       const entity = await store.entities.update(input.name, {
         tags: input.tags,
       });
       return entity
         ? Result.ok(entity)
         : Result.err(new NotFoundError(`Entity "${input.name}" not found`));
     },
   });
   ```

2. The trail is automatically registered via the `entity` module import in `app.ts`.
3. Run tests: `bun test`

## Running warden

```bash
trails warden
```

Checks governance rules: destructive trails declare permits, `composes` declarations match `ctx.compose()` calls, `on:` references resolve to known signals, etc.

## Inspecting the app

```bash
# Inspect one trail or resource
trails survey --module ./src/app.ts entity.show
trails survey trail --module ./src/app.ts entity.show

# See saved topo history and pins
trails topo history --root-dir .

# Compile the committed lock artifacts
trails compile --module ./src/app.ts --permit '{"actors":[],"id":"local-dev","scopes":["topo:write"]}'

# Get the broader machine-readable report
trails survey --module ./src/app.ts
trails survey brief --module ./src/app.ts
trails survey diff --module ./src/app.ts
```

Use `trails topo *` for topo history and pin management. Use `trails compile` to write committed lock artifacts and `trails validate` in CI to check them. `survey` remains the broader introspection surface for list, detail, and diff output.

## Signals

The demo exercises the lexicon's reactive activation primitive end-to-end. A producer trail declares the signal it fires, calls `ctx.fire()` from its implementation, and any trail that lists the signal in `on:` runs automatically.

```typescript
// src/signals/entity-signals.ts
export const updated = signal('entity.updated', {
  from: ['entity.add', 'entity.delete'],
  payload: z.object({
    action: z.enum(['created', 'updated', 'deleted']),
    entityId: z.string(),
    entityName: z.string(),
    timestamp: z.string(),
  }),
});

// src/trails/entity.ts -- producer
export const add = trail('entity.add', {
  fires: [updated],
  input: z.object({
    name: z.string(),
    tags: z.array(z.string()),
    type: z.string(),
  }),
  resources: [entityStoreResource],
  implementation: async (input, ctx) => {
    const store = entityStoreResource.from(ctx);
    const entity = await store.entities.insert(input);
    await ctx.fire?.(updated, {
      action: 'created',
      entityId: entity.id,
      entityName: entity.name,
      timestamp: entity.createdAt,
    });
    return Result.ok(entity);
  },
  // ...
});

// src/trails/notify.ts -- consumer
export const notifyEntityUpdated = trail('entity.notify-updated', {
  on: ['entity.updated'],
  input: z.object({ entityName: z.string() }),
  implementation: (input, ctx) => {
    // Runs whenever entity.updated fires.
    ctx.logger?.info('Entity updated', { name: input.entityName });
    return Result.ok({ notified: true });
  },
  // ...
});
```

The warden enforces that signal declarations and consumers stay aligned, and that every `on:` reference resolves to a signal definition the topo actually knows about. See `__tests__/signals.test.ts` for the end-to-end proof.
