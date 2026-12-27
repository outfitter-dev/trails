---
description: Serve your trails to remote agents at a URL, ask callers for a credential, let browsers in deliberately, and look up the host, origin, credential and OAuth rules.
---

# MCP Over HTTP

By the end of this page agents can reach the peaks app at a URL instead of starting it as a local process, and callers without the right token are turned away.

You need the app from [Getting Started](../start/getting-started.md), with the [MCP surface](mcp.md) added. The tools, names, schemas and results are the ones that page describes. Only the way in changes.

## Serve the tools on Bun

If a trail in your app already [requires a scope](../guides/permits.md), this first version refuses to start. Go straight to [Ask for a credential](#ask-for-a-credential).

Create `bin/mcp-http.ts`:

```typescript
import { surface } from '@ontrails/mcp/bun';

import { app } from '../src/app.js';

const server = await surface(app, { health: true, port: 3000 });
console.log(`MCP server at ${server.url}`);
```

```bash
bun bin/mcp-http.ts
```

```text
MCP server at http://127.0.0.1:3000/mcp
```

It listens on `127.0.0.1` and answers at `/mcp`. `health: true` adds `/health`, which returns `{"ok":true}`. Call `server.close()` at shutdown: it stops new requests, gives running ones up to five seconds (`drainTimeoutMs`), and then releases the app's resources.

## Check it

```bash
curl -X POST http://127.0.0.1:3000/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"my_app_peak_show","arguments":{"id":"rainier"}}}'
```

```text
event: message
data: {"result":{"content":[{"type":"text","text":"{\"elevationM\":4392,\"name\":\"Mount Rainier\"}"}],"structuredContent":{"elevationM":4392,"name":"Mount Rainier"}},"jsonrpc":"2.0","id":1}
```

## Shape it

### Ask for a credential

`bearerAuth` requires a token on every MCP request, including listing the tools:

```typescript
import { surface } from '@ontrails/mcp/bun';
import { createStaticBearerAdapter } from '@ontrails/permits';

import { app } from '../src/app.js';

const token = process.env['PEAKS_TOKEN'];
if (!token) {
  throw new Error('PEAKS_TOKEN is required');
}

await surface(app, {
  bearerAuth: createStaticBearerAdapter({
    permit: { actors: [], id: 'operator', scopes: ['peak:write'] },
    token,
  }),
  port: 3000,
});
```

A request with no token answers `401`:

```text
WWW-Authenticate: Bearer

{"error":{"message":"Missing Bearer credential"}}
```

`bearerAuth` takes an auth adapter or a verifier function, and `/health` stays open. The verified permit is what the trails run with.

Use one of these three, not a combination:

| Option | Use it when | A bad or missing credential |
| --- | --- | --- |
| `bearerAuth` | Every caller must have a token | `401` for the whole request |
| `resolvePermit` | Some tools are public | `200` with an `isError` tool result |
| `oauth` with `resolvePermit` | Clients should find out where to sign in | `401` or `403` with a [challenge](#oauth) for a protected tool |

### Let other hosts and browsers in

By default only requests to `localhost`, `127.0.0.1` and `[::1]` are answered, and any request with an `Origin` header is refused. Name what you allow:

```typescript
await surface(app, {
  allowedHosts: ['peaks.example.com'],
  allowedOrigins: ['https://console.example.com'],
  bearerAuth,
  hostname: '0.0.0.0',
  port: 3000,
});
```

`hostname` is the address to listen on; `allowedHosts` is what callers type. [Host and origin protection](#host-and-origin-protection) has the matching rules.

### Mount it in Hono or your own server

`createFetchHandler()` from `@ontrails/mcp/fetch` returns `{ fetch, close }` and opens no port. It avoids stdio imports, so use this entry on portable runtimes:

```typescript
import { createFetchHandler } from '@ontrails/mcp/fetch';
import { Hono } from 'hono';

import { app } from './src/app.js';

const mcp = createFetchHandler(app);
const server = new Hono();
server.all('/mcp', (c) => mcp.fetch(c.req.raw));

export default server;
```

With `Bun.serve`, pass `fetch: mcp.fetch`. Call `mcp.close()` at shutdown. To run on Workers, see the [Cloudflare adapter](../../adapters/cloudflare/README.md#mcp-host-slot).

## When a request fails

**`403 Forbidden`.** The host or origin is not allowed. Compare the hostname the client uses with `allowedHosts`. If a browser sends the request, add its exact origin, with scheme and port, to `allowedOrigins`. Listing a public hostname does not allow a browser on it.

**`406`, `Client must accept both application/json and text/event-stream`.** Send both types in `Accept`, as in the `curl` above. MCP clients do this for you.

**`405`, `Method not allowed`.** Requests are `POST`. There is no `GET` event stream to open.

**`A bearer credential was presented but this MCP surface has no permit resolver`.** The client sends a token that nothing here checks. Set `bearerAuth` or `resolvePermit`, or remove the token from the client.

**`MCP network surface exposes protected trails without a permit resolver`, at startup.** A trail needs a [permit](../lexicon.md#permit) that no caller could present. Set `bearerAuth` or `resolvePermit`, or `exclude` the trails the message lists.

For other symptoms, see [Troubleshooting](../guides/troubleshooting.md).

## Host and origin protection

These checks run before the body is read and before any credential is checked. They grant no identity and add no CORS headers, so a browser client still needs your own CORS policy.

| Option | Matches | Default |
| --- | --- | --- |
| `allowedHosts` | The hostname in the request URL, exactly, without a port | `localhost`, `127.0.0.1`, `[::1]` |
| `allowedOrigins` | The `Origin` header, exactly: scheme, hostname and port | `[]` |

Hosts:

- Your list replaces the default, and an empty list refuses everything.
- Wildcards, suffixes, `0.0.0.0` and `::` are not hostnames. An invalid entry is refused when the handler is built.
- The runtime's `request.url` decides, and it must be HTTP or HTTPS. A missing `Host` header is fine. One that is present must match the URL's hostname and port, even if it is on the list. IPv6 addresses and default ports are normalized.
- Forwarded headers are never trusted. Behind a proxy, rebuild the `Request` with its external URL first.

Origins:

- A request with no `Origin` passes this check and goes on to the credential check.
- An empty, opaque, malformed or unlisted `Origin` answers `403`, even from the same origin.
- A different scheme or port is a different origin. An entry with a path, query, fragment, user name or more than one origin is refused.

## Credentials

This surface always uses [the network credential posture](../../packages/permits/README.md#the-network-credential-posture): identity enters only through `resolvePermit` or `bearerAuth`.

The resolver receives the request's own `Authorization` value, a bearer token when one can be read from it, and the application `_meta`. Metadata is untrusted and never becomes a header. Each request is verified afresh, nothing is kept for a session, and an unverified token is not passed to the SDK as `authInfo`. The [resource read policy](mcp.md#resource-read-policy) uses the same permit.

`bearerAuth` cannot be combined with `oauth` or with `resolvePermit`.

### OAuth

Set the issuer and the exact public HTTPS address of the MCP endpoint. `resolvePermit` still verifies the token and its audience:

```typescript
const mcp = createFetchHandler(app, {
  allowedHosts: ['peaks.example.com'],
  oauth: {
    issuer: 'https://issuer.example.com',
    resource: 'https://peaks.example.com/mcp',
  },
  resolvePermit,
});
```

Mount both `/mcp` and `/.well-known/oauth-protected-resource/mcp` on `mcp.fetch`. The second serves [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html) metadata, worked out from the tools this surface exposes, including trailhead members and synonyms. Requests must use the configured URL, and the host and origin checks apply to both paths.

- A protected tool with a missing or invalid credential answers `401` with a Bearer challenge that points to the metadata.
- A verified permit that lacks a scope answers `403` with `insufficient_scope` and the scopes the called trail needs.
- Public tools run anonymously.
- The credential is verified once for each call, before the trail runs. In a batch, every selected call is checked before any of them runs, and a repeated request ID is refused.
- Metadata is public and cacheable. MCP responses carry `Cache-Control: private, no-store` and `Vary: Authorization, Cookie`.

Your host owns the issuer, audience and CORS policy. Sign-in from the Claude and ChatGPT clients has not been qualified here; test it with your own issuer.

## Protocol behavior

The same entry serves modern MCP and older clients that use stateless HTTP. A response can stream progress for its own request. There is no separate event stream, session or replay, the retired HTTP+SSE protocol is not supported, and neither are exchanges where the server asks the client for something mid-call.

`close()` stops accepting requests, aborts active ones and closes their streams. An implementation has to honor `ctx.abortSignal` to stop its own work. Clients own their deadlines: an older SDK client can keep a call pending after the stream ends, until it cancels or times out.

## Where to go next

- [MCP Surface](mcp.md): names, schemas, results and resources.
- [Sign-in](../guides/sign-in.md): accept tokens from an identity provider. The [permits package](../../packages/permits/README.md#auth-adapters) lists the JWT, API key and custom adapters.
- [HTTP Surface](http.md): plain HTTP routes for the same trails.

Where this comes from: `packages/mcp/src/` (`fetch.ts`, `fetch-boundary.ts`, `bun.ts`, `bearer-auth.ts`, `oauth.ts`, `request-admission.ts`), and the tests beside them.
