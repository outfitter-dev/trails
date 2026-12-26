# Getting Started with Trails

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
# Requires Bun (https://bun.sh)

# Scaffold a standalone app
bunx @ontrails/trails@0.9.0 create my-app --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'

# Or a configured workspace with one app under apps/my-app
bunx @ontrails/trails@0.9.0 create my-app --workspace --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'

# Or install manually
bun add --exact @ontrails/core@0.9.0 @ontrails/cli@0.9.0 @ontrails/commander@0.9.0 zod
bun add --exact @ontrails/mcp@0.9.0 # MCP surface (optional)
bun add --exact @ontrails/http@0.9.0 @ontrails/hono@0.9.0 # Hono HTTP surface (optional)
# or, for Bun-native HTTP without Hono:
bun add --exact @ontrails/http@0.9.0
bun add --exact -d @ontrails/testing@0.9.0 # Testing (dev)
```

After `bun install`, derive the app-owned lock with the locally installed Trails operator:

- From a standalone app root, run `bun run compile --permit '{"actors":[],"id":"local-dev","scopes":["topo:write"]}'`.
- From a configured workspace root, run `bunx trails compile --app my-app --permit '{"actors":[],"id":"local-dev","scopes":["topo:write"]}'`.

Scaffolding itself does not write locks, and a workspace has no aggregate root lock. The normal compile path records deterministic scaffold provenance in the app lock's `scaffold` overlay.

## Define Your First Trail

Create `src/trails/greet.ts`:

```typescript
import { trail, Result } from '@ontrails/core';
import { z } from 'zod';

export const greet = trail('greet', {
  description: 'Greet someone by name',
  input: z.object({
    name: z.string().describe('Who to greet'),
    loud: z.boolean().default(false).describe('Shout the greeting'),
  }),
  output: z.object({ message: z.string() }),
  intent: 'read',
  examples: [
    {
      name: 'Basic greeting',
      input: { name: 'World' },
      expected: { message: 'Hello, World!' },
    },
    {
      name: 'Loud greeting',
      input: { name: 'World', loud: true },
      expected: { message: 'HELLO, WORLD!' },
    },
  ],
  implementation: (input) => {
    const message = `Hello, ${input.name}!`;
    return Result.ok({
      message: input.loud ? message.toUpperCase() : message,
    });
  },
});
```

This gives you a runnable trail plus a CLI command that takes `name` as an argument or `--name`, and a `--loud` flag, an MCP tool with JSON Schema and `readOnlyHint: true`, examples as test cases, and sync authoring normalized to async at runtime.

## Collect Into a Topo

Create `src/app.ts`:

```typescript
import { topo } from '@ontrails/core';
import * as greetModule from './trails/greet';

export const graph = topo('myapp', greetModule);
```

`topo()` scans module exports for Trails primitives and builds the queryable graph.

## Open a CLI Surface

Create `bin/cli.ts`:

```typescript
import { surface } from '@ontrails/commander';
import { graph } from '../src/app';

await surface(graph);
```

Run it:

```bash
$ bun bin/cli.ts greet --name World
{
  "message": "Hello, World!"
}

$ bun bin/cli.ts greet World --loud
{
  "message": "HELLO, WORLD!"
}
```

Flags, types, defaults, and `--help` text are all derived from the Zod schema.

## Open an MCP Surface

Create `bin/mcp.ts`:

```typescript
import { surface } from '@ontrails/mcp';
import { graph } from '../src/app';

await surface(graph);
```

Same trail contract, different surface. The MCP server exposes `myapp_greet` with JSON Schema input, `readOnlyHint: true`, and examples for agent planning.

## Open an HTTP Surface

Create `bin/http.ts`.

Use Hono when you want framework portability:

```typescript
import { surface } from '@ontrails/hono';
import { graph } from '../src/app';

await surface(graph, { port: 3000 });
```

Use Bun-native HTTP when you want Bun's `Bun.serve({ routes })` path without a third-party runtime:

```typescript
import { surface } from '@ontrails/http/bun';
import { graph } from '../src/app';

await surface(graph, { port: 3000 });
```

The same `greet` trail becomes `GET /greet?name=World` because `intent: 'read'` maps to HTTP GET. See [http-surface.md](http-surface.md) for route derivation, OpenAPI, Hono, and Bun-native details.

## Test with testAll

Create `src/__tests__/app.test.ts`:

```typescript
import { testAll } from '@ontrails/testing';
import { graph } from '../app';

testAll(graph);
```

Run it:

```bash
$ bun test
 5 pass
 0 fail
 3 expect() calls
Ran 5 tests across 1 file.
```

`testAll(graph)` runs: topo validation, example execution (input/output assertions), contract checks (output matches schema), and detour verification. Use `testExamples(graph)` for example assertions only.

## Adding More Trails

Create `src/trails/math.ts`:

```typescript
import { trail, Result } from '@ontrails/core';
import { z } from 'zod';

export const add = trail('math.add', {
  input: z.object({
    a: z.number().describe('First number'),
    b: z.number().describe('Second number'),
  }),
  output: z.object({ result: z.number() }),
  intent: 'read',
  examples: [
    { name: 'Add two numbers', input: { a: 2, b: 3 }, expected: { result: 5 } },
  ],
  implementation: (input) => Result.ok({ result: input.a + input.b }),
});
```

Update `src/app.ts`:

```typescript
import { topo } from '@ontrails/core';
import * as greetModule from './trails/greet';
import * as mathModule from './trails/math';

export const graph = topo('myapp', greetModule, mathModule);
```

Dotted trail ID `math.add` becomes:

- CLI subcommand: `myapp math add --a 2 --b 3`
- MCP tool: `myapp_math_add`

No additional configuration needed.

## Composing Trails

A trail can compose other trails to accomplish a higher-level task. Create `src/trails/add-and-double.ts`:

```typescript
import { trail, Result } from '@ontrails/core';
import { z } from 'zod';
import { add } from './math.js';

export const addAndDouble = trail('math.add-and-double', {
  composes: [add],
  input: z.object({
    a: z.number().describe('First number'),
    b: z.number().describe('Second number'),
  }),
  output: z.object({ result: z.number() }),
  intent: 'read',
  examples: [
    { name: 'Add and double', input: { a: 2, b: 3 }, expected: { result: 10 } },
  ],
  implementation: async (input, ctx) => {
    const sum = await ctx.compose(add, input);
    if (sum.isErr()) return sum;
    return Result.ok({ result: sum.value.result * 2 });
  },
});
```

Import the module in `src/app.ts` and pass it to `topo()`, as you did for `math`. Warden's `dead-public-trail` rule warns about an exported trail that no topo contains.

Rules for composition:

- Declare dependencies with `composes`
- Call them with `ctx.compose()` — prefer trail objects where in scope, use string IDs as an escape hatch, and never call `.implementation()` directly
- Propagate errors: `if (result.isErr()) return result;`
- The warden verifies `composes` matches actual `ctx.compose()` calls

## Using Resources

When trails need infrastructure — databases, API clients, caches — declare them as resources.

Define a resource in `src/resources/db.ts`:

```typescript
import { resource, Result } from '@ontrails/core';

export const db = resource('db.main', {
  create: (resourceCtx) =>
    Result.ok(openDatabase(resourceCtx.env?.DATABASE_URL)),
  dispose: (conn) => conn.close(),
  mock: () => createInMemoryDb(),
});
```

Register resources in the topo alongside trails:

```typescript
import { topo } from '@ontrails/core';
import * as greetModule from './trails/greet';
import * as resources from './resources/db';

export const graph = topo('myapp', greetModule, resources);
```

Use in a trail by declaring `resources` and accessing via `db.from(ctx)`:

```typescript
import { NotFoundError, Result, trail } from '@ontrails/core';
import { z } from 'zod';
import { db } from '../resources/db';

export const lookup = trail('lookup', {
  resources: [db],
  input: z.object({ id: z.string().describe('Record ID') }),
  output: z.object({ name: z.string() }),
  intent: 'read',
  implementation: async (input, ctx) => {
    const conn = db.from(ctx);
    const record = await conn.findById(input.id);
    if (!record) return Result.err(new NotFoundError(`No record: ${input.id}`));
    return Result.ok({ name: record.name });
  },
});
```

The `mock` factory means `testAll(graph)` works with no additional configuration — the in-memory database is used automatically in tests.
