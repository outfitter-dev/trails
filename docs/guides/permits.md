---
description: Require scopes on a trail, supply a permit on the CLI and over stdio MCP, verify a bearer token on HTTP, read the caller inside a trail, and test the allowed and refused paths.
---

# Permits

At the end of this guide only callers you allow can add a peak. You run `peak.add` as a named operator on the CLI, as a local agent over MCP, and with a secret token over HTTP, and your tests check that everyone else is refused.

A [permit](../lexicon.md#permit) says who is calling and what they may do. It holds an `id`, a list of `scopes` such as `peak:write`, and `actors`, the parties acting on that identity's behalf. A trail names the scopes it needs. The surface works out the caller's permit, and Trails compares the two before your code runs.

[Safety Model](../concepts/safety-model.md) explains how permits fit with intent, resources and surfaces.

You need the app from [Getting Started](../start/getting-started.md) with the `peak.add` trail from [Resources](resources.md). The MCP and HTTP steps also need those surfaces, which `bunx trails add surface` creates.

## Require a scope

In `src/trails/peak.ts`, `peak.add` says that anyone may run it. Replace `permit: 'public'` with the scope a caller needs:

<!-- ropes-disable-next-line code-block-parse -->

```typescript
permit: { scopes: ['peak:write'] },
```

That is the whole change. The implementation contains no check, and the rule is the same on every surface.

| `permit` on the trail | Who may run it |
| --- | --- |
| `{ scopes: ['peak:write'] }` | A caller whose permit has every scope in the list |
| `'public'` | Anyone, because you decided so |
| Left out | Anyone, but [Warden](warden.md) warns on a trail that writes and reports an error on one that destroys |

Name scopes `entity:action`. They are compared as exact strings, so `peak:*` does not cover `peak:write`.

A trail that calls `peak.add` through `ctx.compose()` does not get around the check. The composed trail runs with the caller's permit, so [declare its scopes on the composing trail](composing-trails.md) too.

## See it refused

```bash
bun bin/cli.ts peak add hood --name "Mount Hood" --elevation-m 3429; echo "exit code: $?"
```

```text
Error: No permit provided
  Required scopes: peak:write
  Grant with: --permit '{"actors":[],"id":"<caller-id>","scopes":["peak:write"]}'
exit code: 4
```

A permit without the right scope is refused too, with `Error: Missing scopes: peak:write`. `peak show` still works for everyone.

## Supply a permit on the CLI

The scaffolded `bin/cli.ts` registers `permitPreset()`, which adds the `--permit` flag. State who you are and what you may do:

```bash
bun bin/cli.ts peak add hood --name "Mount Hood" --elevation-m 3429 \
  --permit '{"actors":[],"id":"local-dev","scopes":["peak:write"]}'
```

```text
{
  "elevationM": 3429,
  "name": "Mount Hood"
}
```

`"actors":[]` says that you know of nobody acting on this identity's behalf.

If the CLI always runs as the same local operator, set the permit in `bin/cli.ts` as `launchCredentials`. The [CLI guide](../surfaces/cli.md#identity) has the code and the order in which flags and launch credentials apply.

A permit given this way is asserted, not verified. Whoever can run the CLI can write any `id` and any scope, so it prevents accidents and records intent on a machine you already trust. It does not protect the app from that person. When callers are on other machines, [verify a token](#verify-a-bearer-token-on-http).

## Supply a permit over stdio MCP

An MCP server on stdio is a local process that serves one client. The client has no way to present a permit, so the entry file that launches the server supplies it. In `bin/mcp.ts`, add `launchCredentials`. It needs a Trails version newer than `0.9.0`:

```typescript
await surface(app, {
  launchCredentials: {
    permit: { actors: [], id: 'local-agent', scopes: ['peak:write'] },
  },
  overlays,
});
```

Every client that starts this file gets those scopes. Grant only what the agent needs.

To check it, call the tool:

```bash
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"my_app_peak_add","arguments":{"id":"baker","name":"Mount Baker","elevationM":3286}}}' \
  | bun bin/mcp.ts
```

The last line has the new peak in `structuredContent`. Without `launchCredentials` it has `"isError":true` and the text `No permit provided`.

To read the permit or a token from the command line or the environment instead of fixing it in the file, use [`readMcpLaunchCredentials`](../../packages/mcp/README.md#launch-credentials-on-stdio).

## Verify a bearer token on HTTP

A surface that other machines can reach accepts identity only from a verifier: code that checks a credential in the request and returns the permit it stands for. A permit the caller states, `launchCredentials`, and a permit from `createContext` are never accepted there. A development permit is not a substitute either. Until you add a verifier, `bin/http.ts` refuses to start, because it would expose `peak.add` with nothing to check the caller.

Install `@ontrails/permits` at the same version as your other `@ontrails/*` packages:

```bash
bun add --exact @ontrails/permits@0.9.0
```

Replace `bin/http.ts` with this version, which accepts one secret token:

```typescript
import { surface } from '@ontrails/hono';
import {
  createStaticBearerAdapter,
  resolvePermitFromInput,
} from '@ontrails/permits';

import { app } from '../src/app.js';

const token = process.env['PEAKS_TOKEN'];
if (!token) {
  throw new Error('PEAKS_TOKEN is required');
}

const auth = createStaticBearerAdapter({
  permit: { actors: [], id: 'operator', scopes: ['peak:write'] },
  token,
});

await surface(app, {
  port: 3000,
  resolvePermit: ({ authorization, bearerToken, requestId }) =>
    resolvePermitFromInput({
      authorization,
      bearerToken,
      graph: app,
      requestId: requestId ?? crypto.randomUUID(),
      resources: { auth },
      surface: 'http',
    }),
});
```

The adapter checks the token and returns the permit. `resolvePermitFromInput` runs the adapter, checks the shape of its permit, and turns its failures into the `AuthError` that HTTP answers with `401`. The caller chooses none of the identity or scopes.

Start it with a random token, kept out of source control:

```bash
export PEAKS_TOKEN="$(openssl rand -hex 32)"
bun bin/http.ts
```

From another terminal with the same `PEAKS_TOKEN`, send the request:

```bash
curl -s -w '\n%{http_code}\n' localhost:3000/peak/add \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $PEAKS_TOKEN" \
  -d '{"id":"olympus","name":"Mount Olympus","elevationM":2432}'
```

```text
{"data":{"elevationM":2432,"name":"Mount Olympus"}}
200
```

Then try the two requests that must fail. Without the `Authorization` header:

```text
{"error":{"category":"permission","code":"PermitError","message":"No permit provided"}}
403
```

With `Authorization: Bearer wrong`:

```text
{"error":{"category":"auth","code":"AuthError","message":"Invalid bearer token"}}
401
```

A wrong token is refused on public trails too. It never turns into an anonymous call. [The network credential posture](../../packages/permits/README.md#the-network-credential-posture) lists all of these rules, and you need them if you write your own `resolvePermit`.

One shared token suits a private operator endpoint. Choose another adapter when it does not fit:

| Callers | Use |
| --- | --- |
| People who sign in, or services with tokens from an identity provider | [Sign-in](sign-in.md) |
| Callers with API keys that you look up in a store | [`createTokenCallbackAdapter`](../../packages/permits/README.md#opaque-tokens-and-api-key-lookup) |
| Anything else | A [custom adapter](../../packages/permits/README.md#custom-adapters) |

Agents that connect over HTTP need the same kind of check. [MCP over HTTP](../surfaces/mcp-http.md#ask-for-a-credential) shows it. Keep each network surface in an entry file of its own, apart from any that sets a fixed permit.

## Find out who is calling

Inside an implementation, `ctx.permit` is the permit the trail runs with, or `undefined` for an anonymous caller. Create `src/trails/caller.ts`:

```typescript
import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

export const show = trail('caller.show', {
  description: 'Show who the app thinks you are',
  examples: [{ input: {}, name: 'Current caller' }],
  implementation: (_input, ctx) =>
    Result.ok({
      id: ctx.permit?.id ?? null,
      scopes: [...(ctx.permit?.scopes ?? [])],
    }),
  input: z.object({}),
  intent: 'read',
  output: z.object({
    id: z.string().nullable(),
    scopes: z.array(z.string()),
  }),
  permit: 'public',
});
```

Add the module to the topo in `src/app.ts`, then ask:

```bash
bun bin/cli.ts caller show --permit '{"actors":[],"id":"local-dev","scopes":["peak:write"]}'
```

```text
{
  "id": "local-dev",
  "scopes": [
    "peak:write"
  ]
}
```

Without the flag, `id` is `null` and `scopes` is empty.

Leave scope checks to the `permit` field. Use `ctx.permit` for rules that depend on the data, such as letting people change only their own records. Import `PermissionError` from `@ontrails/core` and return it, so that every surface reports the refusal correctly:

```typescript
if (ctx.permit?.id !== record.ownerId) {
  return Result.err(new PermissionError('Only the owner may change this'));
}
```

`getPermit(ctx)` from `@ontrails/permits` returns the same permit typed with the optional `roles` and `metadata` that an adapter may add. If your callers come from more than one issuer, two of them can share an `id`. Store the key from [`derivePermitIdentityKey`](../../packages/permits/README.md#permits-and-scopes) instead.

## Test both paths

The scaffolded `__tests__/examples.test.ts` runs every example with a permit that holds all the scopes in the app. Your examples therefore keep passing, and none of them shows that a caller can be refused. Write that test yourself, in `__tests__/peak-permits.test.ts`:

```typescript
import { expect, test } from 'bun:test';

import { run } from '@ontrails/core';
import type { BasePermit } from '@ontrails/core';
import {
  createPermitForTrail,
  createTestPermit,
} from '@ontrails/permits/testing';

import { app } from '../src/app.js';
import { peakStore } from '../src/resources/peaks.js';
import { add } from '../src/trails/peak.js';

const shasta = { elevationM: 4322, id: 'shasta', name: 'Mount Shasta' };

const addAs = async (permit?: BasePermit) =>
  await run(app, 'peak.add', shasta, {
    ctx: permit ? { permit } : {},
    resources: { [peakStore.id]: await peakStore.mock?.() },
  });

test('a caller with the right scope can add a peak', async () => {
  const result = await addAs(createPermitForTrail(add));
  expect(result.isOk()).toBe(true);
});

test('an anonymous caller is refused', async () => {
  const result = await addAs();
  expect(result.isErr() && result.error.message).toBe('No permit provided');
});

test('a caller with another scope is refused', async () => {
  const result = await addAs(createTestPermit({ scopes: ['peak:read'] }));
  expect(result.isErr() && result.error.message).toBe(
    'Missing scopes: peak:write'
  );
});
```

`createPermitForTrail` builds a permit with exactly the scopes a trail declares, and returns `undefined` for a trail that declares none. `createTestPermit` builds one with the `id`, `scopes`, `roles` and other fields you pass.

`bun test` passes. Change `peak.add` back to `permit: 'public'` for a moment and the two refusal tests fail, which is how you know they work.

These tests call the trail directly. They do not check your verifier, so keep the `curl` requests above for that.

### Give your other tests a permit

A [scenario](testing.md#test-several-trails-in-a-row) supplies a permit for each step that needs one. A test that runs `peak.add` with `run()` is now refused with `No permit provided`. If you followed [Signals](signals.md#check-that-the-consumer-ran), `__tests__/journal.test.ts` has two of them. Build a permit there and pass it to both `peak.add` calls:

```typescript
import { createTestPermit } from '@ontrails/permits/testing';

const ctx = { permit: createTestPermit({ scopes: ['peak:write'] }) };

await run(app, 'peak.add', shasta, { ctx, resources });
```

## Update the lock

If you have compiled the app before, `trails.lock` records that anyone may call `peak.add`. Asking for a scope breaks those callers, so a plain compile stops with `Topo contains 1 breaking change(s)`.

If nobody else calls the app yet, accept the break and commit the lock:

```bash
bunx trails compile --permit '{"actors":[],"id":"local-dev","scopes":["topo:write"]}' --force
```

The lock keeps a record of the break, and Warden shows it as a `pending-force` warning from then on. If other people already call `peak.add`, tell them which scope to ask for first. [Troubleshooting](troubleshooting.md#topo-contains-1-breaking-changes) has the other choices.

## When something goes wrong

- **`No permit provided`** The caller is anonymous. Pass `--permit`, set `launchCredentials`, or send the token. If `createContext` returns a permit, the CLI, MCP and network HTTP surfaces discard it.
- **`Missing scopes: peak:write`** The permit arrived without that exact scope. Run `caller show` the same way to see what it holds.
- **`HTTP network surface exposes protected trails without a permit resolver`** Add `resolvePermit` as above, or [exclude the trail](troubleshooting.md#http-network-surface-exposes-protected-trails-without-a-permit-resolver).
- **`--permit is disabled by host policy (derived:auth-resource-declared)`** The topo contains an `auth` resource, so a stated permit is refused, on stdio MCP as well. Present a token instead. [Sign-in](sign-in.md#keep-local-commands-working) explains the choices.

For anything else, see [Troubleshooting](troubleshooting.md#permits).

## Where to go next

- [Sign-in](sign-in.md) accepts tokens from an identity provider and adds `login` to your CLI.
- [The permits package](../../packages/permits/README.md) lists every adapter, the fields of a permit and the rules for network surfaces.
- [ADR-0012](../adr/0012-connector-agnostic-permits.md) records why trails declare permits and surfaces resolve them.

Where this comes from: `packages/core/src/execute.ts`, `packages/permits/src/reconcile.ts`, `boundary.ts`, `adapters/static-bearer.ts` and `testing.ts`, and their tests.
