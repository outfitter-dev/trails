# HTTP Surface Reference

Trails HTTP support has a shared core plus HTTP bindings:

- `@ontrails/http` owns route derivation, OpenAPI derivation, and the shared Web Fetch request kernel.
- `@ontrails/hono` opens the derived routes through Hono.
- `@ontrails/http/bun` opens the same derived routes through Bun-native serving.
- `@ontrails/http/fetch` exposes in-process Web Fetch handlers for adapters and tests.

## Install

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/http@0.9.0 @ontrails/hono@0.9.0
# or, for Bun-native serving:
bun add --exact @ontrails/http@0.9.0
```

## Open With Hono

```typescript
import { surface } from '@ontrails/hono';
import { graph } from './app.js';

await surface(graph, { port: 3000 });
```

## Open With Bun-Native HTTP

```typescript
import { surface } from '@ontrails/http/bun';
import { graph } from './app.js';

await surface(graph, { port: 3000 });
```

When the topo has trails that declare a `permit`, pass `resolvePermit` to turn the request credential into a permit. Without it, opening the surface fails with a `ValidationError`.

The Bun-native binding uses Bun's native serving fast path and falls back to the shared Web Fetch handler where needed. It does not add a third-party runtime dependency.

## Route Derivation

HTTP routes are derived from trail contracts:

| Trail field | HTTP method | Input source |
| --- | --- | --- |
| `intent: 'read'` | `GET` | Query string |
| `intent: 'write'` or omitted | `POST` | JSON body |
| `intent: 'destroy'` | `DELETE` | JSON body |

Trail IDs become paths by replacing dots with slashes. `entity.show` becomes `/entity/show`.

## Pure Derivations

Use pure derivation APIs when you need to inspect or persist HTTP shape without opening a server:

```typescript
import { deriveHttpRoutes, deriveOpenApiSpec } from '@ontrails/http';

const routes = deriveHttpRoutes(graph);
if (routes.isErr()) return routes;

const spec = deriveOpenApiSpec(graph, { basePath: '/api' });
```

`deriveHttpRoutes()` returns `Result.err(ValidationError)` when two trails derive the same `(method, path)` pair. `deriveOpenApiSpec()` emits OpenAPI 3.1 from the same input/output schemas used by CLI, MCP, and tests.

## Fetch Kernel

Adapters consume the shared fetch kernel so Hono and Bun keep the same semantics:

```typescript
import { createFetchHandler, createRouteHandler } from '@ontrails/http/fetch';
import { deriveHttpRoutes } from '@ontrails/http';

const fetchHandler = createFetchHandler(graph);
const fetchResponse = await fetchHandler(
  new Request('https://example.com/entity/show?name=Alpha')
);
if (fetchResponse.status !== 200) throw new Error('unexpected HTTP response');

const routes = deriveHttpRoutes(graph);
if (routes.isErr()) return routes;
const route = routes.value.find(
  (candidate) => candidate.trailId === 'entity.show'
);
if (route === undefined) throw new Error('entity.show route not found');
const handler = createRouteHandler(route);
const routeResponse = await handler(
  new Request('https://example.com/entity/show?name=Alpha')
);
if (routeResponse.status !== 200) throw new Error('unexpected route response');
```

The kernel owns query/body parsing, public error rendering, request IDs, abort propagation, content-length validation, and webhook parsing behavior.

## Testing

Use `createHttpHarness()` for in-process HTTP checks and `testSurfaceParity()` when you want CLI, MCP, and HTTP examples to agree:

```typescript
import { expect, test } from 'bun:test';
import { createHttpHarness } from '@ontrails/testing/http';
import { testSurfaceParity } from '@ontrails/testing/surface-parity';
import { graph } from './app.js';

test('shows an entity over HTTP', async () => {
  const http = createHttpHarness({ graph });
  const response = await http.get('/entity/show', { name: 'Alpha' });
  expect(response.status).toBe(200);
});

testSurfaceParity(graph);
```
