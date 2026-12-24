# Permit identity and actor migration

Execution permits now require `actors: readonly PermitActor[]`. This is a breaking 0.x contract change in Core and Permits. Update custom adapters, host-injected contexts, and test fixtures together. Permit validation has no default or compatibility mode for omitted actors. The one exception is inline `--permit` JSON on the CLI, where a missing `actors` is read as `[]`.

```typescript
const localPermit = { actors: [], id: 'operator', scopes: ['topo:write'] };
```

```bash
trails compile --module ./src/app.ts --permit '{"actors":[],"id":"operator","scopes":["topo:write"]}'
```

## MCP hosts pass identity as a launch credential

An MCP surface no longer takes a permit from `createContext`. A permit seeded there is discarded on every posture, with one warning on the seeded logger, and protected trails then answer with a permission error. Move the permit to `launchCredentials` and leave the logger and extensions where they are:

```typescript
await surface(graph, {
  createContext: () => createTrailContext({ logger }),
  launchCredentials: { permit: operatorPermit },
});
```

A host that verified a token itself and seeded the result passes the token instead, with its verifier as `resolvePermit`. The surface verifies it, retries a failed verification on the next request, and verifies again once the permit expires:

```typescript
await surface(graph, {
  launchCredentials: { token: process.env['MYAPP_TOKEN'] },
  resolvePermit,
});
```

A fixed permit is an asserted kind. When the app declares an `auth` resource it is refused unless the host sets `assertedKinds: { allow: true, maxScopes: [...] }`. A network host verifies each caller through `resolvePermit` and cannot use launch credentials.

## CLI hosts pass identity as a launch credential

The CLI follows the same rule. A permit from `createContext` is discarded with one warning on the seeded logger. A CLI that runs as a fixed local operator passes the permit in `launchCredentials`, and one that reads its own token passes that instead:

```typescript
await surface(graph, {
  createContext: () => createTrailContext({ logger }),
  launchCredentials: { permit: operatorPermit },
});
```

A permit flag on the command line replaces the launch credential. A flag that is refused fails the command; it never falls back to the launch credential. The permit is an asserted kind, so an app with an `auth` resource also needs `assertedKinds`, which `@ontrails/commander` now accepts.

A token with no verifier is now an `AuthError` (exit code 9) in the CLI and on in-process HTTP routes. It was a `ValidationError` (exit code 1). A custom `resolvePermitFromToken` keeps the error it returns.

HTTP on the host posture, the library surface, the TUI, and schedule runtimes still accept a permit from `createContext`: their caller is the host itself.

## WebSocket hosts verify each connection

The RPC WebSocket host (`surface` and `createRpcWebSocketHost` from `@ontrails/rpc/websocket`) is a network surface and now follows the same rules as HTTP and MCP over HTTP. Four things change for an existing host:

- A permit from `createContext` is discarded, with one warning on the seeded logger. Callers that relied on it now get a permission error on protected trails. Verify each connection in `resolvePermit` instead.
- A topo that exposes protected trails needs a resolver. Without one `createRpcWebSocketHost` returns a `ValidationError` with code `network_surface_missing_verifier`, and `surface` throws it. Add `resolvePermit`, or `exclude` the protected trails from this surface.
- An upgrade that presents a credential when no resolver is configured closes with 1008. It used to connect as anonymous.
- A permit is good until its `expiresAt`, not for as long as the socket. The next request after that, other than `trails.cancel`, answers an `AuthError` and the socket closes with 1008. Reconnect with a current credential.

```typescript
await surface(graph, {
  createContext: () => createTrailContext({ logger }),
  resolvePermit: ({ bearerToken }) =>
    bearerToken === undefined ? Result.ok(null) : verify(bearerToken),
});
```

Answer `null` when the upgrade carries no credential, so anonymous clients keep the public trails. The in-process kernel (`createRpcHandler`) and `createRpcHarness` still take the permit from their caller, the host itself, which passes it to `createState`. They apply the same `expiresAt` check.

## Actor evidence

An explicit empty chain means no known acting-party evidence. Only trusted adapter evidence can support `verified: true`; do not copy caller assertions into that field. Each actor has a nonempty `id` and `kind`, a boolean `verified`, and an optional nonempty issuer naming its own identity namespace. Permit issuer names the attester and does not implicitly supply any actor's namespace. The first actor is current; remaining entries preserve nearest-to-oldest delegation history.

Optional permit `expiresAt` is finite Unix epoch milliseconds. JWT `exp` is converted from seconds once, preserving fractional values and rejecting overflow; clock tolerance never extends the recorded deadline. Missing expiry remains unknown. The RPC kernel refuses requests once the connection permit's deadline passes. Trail execution itself does not check `expiresAt`, and there is no in-place credential refresh for a long-lived connection.

For global subject routing or shared cross-issuer persistence, use `derivePermitIdentityKey` from `@ontrails/permits` and handle its `Result`. The key preserves exact issuer, subject and optional tenant as a JSON tuple. Issuerless local permits are valid for local execution but cannot produce this global key. Do not silently rekey existing app records. Stash remains a single-local-authority example with local foreign keys and no invented issuer; federation requires an explicit issuer binding and a separately authored data migration.

JWT mappings retain validated attester and expiry, derive current-first `act` chains, and use `client_id`/`azp` only when `act` is absent. The bounded stock profile and namespace limitations are documented in the [Permits fieldguide](../../packages/permits/README.md#permits-and-scopes). Existing custom adapters must explicitly author their own actor evidence. Test permit factories construct `actors: []` for new synthetic permits; they do not repair incoming data.

New traces carry complete identity evidence through execution, manual spans, signal lifecycle records and parented activations. Parentless activations can remain identity-unknown. Historical `TraceRecord.permit.actors` remains optional so old records retain uncertainty. Developer SQLite version-2 stores upgrade in place by adding nullable columns within the existing schema transaction; old rows retain unknown actors, distinct from newly stored `[]`. Do not fabricate historical actor evidence. Invalid stored JSON fails on read. Existing version-1 reset behavior is unchanged.

OTel actor evidence is an ordered JSON string at `trails.permit.actors`; attester is `trails.permit.issuer`. Consumers that previously assumed only subject and tenant should accept these additional fields. The query trail exposes the same Core-derived trace identity schema. No live database migration command or external identity-provider change is required by this guide.
