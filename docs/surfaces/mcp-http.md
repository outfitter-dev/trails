# MCP Over HTTP

`@ontrails/mcp/fetch` builds a Web-standard MCP HTTP entry from the same tools and resources as stdio. It serves modern requests and legacy stateless requests through the official SDK. The entry returns `fetch(request): Promise<Response>` and `close()` for shutdown. Import this subpath in portable runtimes; the root `@ontrails/mcp` entry also exposes stdio.

## Bun

```typescript
import { createFetchHandler } from '@ontrails/mcp/fetch';
import { graph } from './app';

const mcp = createFetchHandler(graph);
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 3000,
  fetch: mcp.fetch,
});

// At shutdown:
await mcp.close();
server.stop();
```

`close()` stops accepting MCP requests, aborts active server instances and closes their response streams in both eras. Trail implementations must honor their abort signal to stop their own asynchronous work. Clients control their request deadlines and cancellation; a legacy SDK client can retain a pending call after EOF until it cancels or reaches that deadline.

## Hono

Attach the same function at an explicit route. Hono owns routing; the MCP entry owns protocol handling.

```typescript
import { Hono } from 'hono';
import { createFetchHandler } from '@ontrails/mcp/fetch';
import { graph } from './app';

const mcp = createFetchHandler(graph);
const app = new Hono();
app.all('/mcp', (context) => mcp.fetch(context.req.raw));

export default app;
```

The SDK preserves request-scoped SSE responses for progress and other related messages. This is distinct from an independent GET event stream or session replay. The legacy lane is stateless: it does not restore the retired session-based HTTP+SSE protocol or support interactive exchanges requiring a persistent server-to-client channel.

## Host And Origin Protection

The boundary runs before SDK dispatch, body parsing and permit resolution. It protects the network/browser boundary; it grants no identity and configures no CORS response headers.

| Option | Meaning | Default |
| --- | --- | --- |
| `allowedHosts` | Exact request URL hostnames, without ports | `localhost`, `127.0.0.1`, `[::1]` |
| `allowedOrigins` | Exact serialized HTTP(S) origins, including scheme and effective port | `[]` |

Configured hosts replace the defaults; an empty host list denies every request. Wildcards, suffix rules and unspecified bind addresses such as `0.0.0.0` or `::` are not request hostnames. Configuration is validated once, and invalid entries fail construction.

The fetch runtime's `request.url` is authoritative and must use HTTP or HTTPS. A missing Host header is valid. A present Host must be a valid authority matching the request URL's hostname and effective port. Conflicting authorities fail even if one is allowlisted. IPv6 and default ports use URL-aware normalization. Trusted reverse proxies must reconstruct the Request at their own boundary; this entry never infers trust from forwarded headers.

An absent Origin is valid. A present empty, opaque, malformed or unlisted Origin returns 403. Same-origin browser callers must explicitly list the endpoint origin; allowing a public hostname does not allow browser origins automatically. Origins compare scheme, hostname and effective port, so a different port or scheme is distinct. Credentials, paths, query strings, fragments and multiple origins are rejected rather than normalized into permission. The initial profile accepts HTTP(S) origins only.

```typescript
const mcp = createFetchHandler(graph, {
  allowedHosts: ['api.example.com'],
  allowedOrigins: ['https://console.example.com'],
  resolvePermit,
});
```

No-Origin clients still pass through ordinary permit resolution. Host and Origin checks do not replace authentication, authorization or a deployment's separate CORS policy.

## Request Credentials And Current Gates

The fresh HTTP server instance receives the actual request's raw Authorization value. Tools and resource list/read operations use the existing shared permit resolver with that value, a best-effort bearer token, and SDK-normalized application `_meta`. Metadata is untrusted context and is never promoted into a header. The entry does not label an unverified token as SDK `authInfo` or cache a protocol-session permit.

The [resource read policy](mcp.md#resource-read-policy) applies without a second verification path. A selected credential failure remains terminal. This entry always builds on the `network` credential posture: identity enters only through `resolvePermit` or `bearerAuth`; a `createContext` permit is discarded at runtime with a diagnostic and is never a fallback for tools or resource reads; `extra.permit` is ignored; a presented bearer with no resolver answers an `AuthError`; and exposing protected trails without a resolver is refused when the handler is built. Apps that seeded a local-host permit through `createContext` move that credential into a verifier passed as `resolvePermit`.

Without `oauth` or `bearerAuth`, a credential failure on a tool call answers HTTP 200 with an `isError` tool result. Pass `bearerAuth` (an auth adapter such as `createStaticBearerAdapter` from `@ontrails/permits`, or a verifier function) to require a Bearer credential on every MCP request and answer HTTP 401 with `WWW-Authenticate: Bearer` otherwise. `bearerAuth` cannot be combined with `oauth` or with a top-level `resolvePermit`. For a ready Bun server with a health route and graceful shutdown, use `surface` from `@ontrails/mcp/bun`; see the [package README](../../packages/mcp/README.md#portable-http-entry).

## OAuth discovery and tool challenges

Configure `oauth` with the issuer and the exact public HTTPS MCP endpoint. `resolvePermit` verifies the request credential and its audience. The endpoint exposes RFC 9728 metadata derived from the tools selected for this surface, including grouped trailhead members and synonyms.

```typescript
const mcp = createFetchHandler(graph, {
  allowedHosts: ['api.example.com'],
  oauth: {
    issuer: 'https://issuer.example.com',
    resource: 'https://api.example.com/mcp',
  },
  resolvePermit,
});
```

Mount both `/mcp` and `/.well-known/oauth-protected-resource/mcp` on the returned fetch handler. Requests must use the configured public endpoint URL. For a trusted TLS proxy, reconstruct the external Request URL at the host boundary. Host and Origin checks apply to discovery too.

Before a protected `tools/call` runs, the shared permits contract turns absent or invalid credentials into HTTP 401 with a Bearer discovery challenge. A verified permit lacking scopes receives HTTP 403 with `insufficient_scope` and the selected trail’s required scopes. Public tools can run anonymously. The verified admission stays local to that request and is reused during execution, so each tool call is verified once. Legacy batches pair admission with each message ID and check every selected call before executing the batch. Duplicate request IDs are refused. Both protocol eras use the same admission. OAuth is configured on the fetch entry, while stdio keeps its launcher-owned credential behavior.

Discovery is public and cacheable. MCP POST responses use `Cache-Control: private, no-store` and `Vary: Authorization, Cookie`. The configured `resource` is the MCP endpoint, and the `scope` challenge describes the called trail. The host owns its issuer, audience and any CORS policy. Live Claude and ChatGPT sign-in flows remain separate adopter qualification.
