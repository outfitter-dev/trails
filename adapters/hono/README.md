# @ontrails/hono

Hono surface adapter for Trails. Use this package when you want to serve a topo over HTTP with Hono while keeping `@ontrails/http` focused on framework-agnostic route building and the shared Web Fetch kernel.

## Usage

```typescript
import { surface } from '@ontrails/hono';
import { graph } from './app';

await surface(graph, { port: 3000 });
```

JSON request bodies are capped at 1 MiB by default. Override the cap with `maxJsonBodyBytes` when a surface intentionally accepts larger JSON payloads:

```typescript
await surface(graph, {
  maxJsonBodyBytes: 2 * 1024 * 1024,
  port: 3000,
});
```

Pass `resolvePermit` to resolve request credentials (`Authorization`, `x-api-key`, `x-auth-token`) into `ctx.permit` before protected trails execute. The adapter builds on the HTTP `network` credential posture: a `createContext` permit is discarded at runtime, a presented credential with no resolver answers 401, and `createApp` refuses a topo that exposes protected trails without a resolver. The adapter forwards request headers to the framework-agnostic HTTP route executor, so a malformed Authorization header reaches the resolver, which must reject it with an `AuthError` to answer `401`. Resolved permits with insufficient scopes return `403`.

Generic non-TrailsError failures return a redacted 500 response while a redacted diagnostic rendering is written to server diagnostics. `TrailsError` responses keep their taxonomy category and class name but redact sensitive message fragments before writing the public body.

For custom HTTP integrations or route inspection, keep using `deriveHttpRoutes()` from `@ontrails/http`. For a framework-neutral runtime handler, use `createRouteHandler()` or `createFetchHandler()` from `@ontrails/http/fetch`. For Bun-native serving without Hono, use `@ontrails/http/bun`.

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/http@0.9.0 @ontrails/hono@0.9.0
```

## Migration

<!-- warden-ignore-next-line -->
This package replaces the old `@ontrails/http/hono` subpath.

<!-- warden-ignore-next-line -->
- Before: `import { trailhead } from '@ontrails/http/hono'`
- After: `import { surface } from '@ontrails/hono'`
