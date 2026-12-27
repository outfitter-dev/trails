---
description: Accept access tokens from an identity provider on HTTP, add login, logout and status commands to your CLI, and call the service as the person who signed in.
---

# Sign-in

At the end of this guide each person has an identity of their own. Your HTTP surface accepts access tokens from your identity provider, `my-app login` signs a person in from the terminal, and a remote command calls the service as that person.

You need the app from [Permits](permits.md), with a scope on `peak.add`, the `caller.show` trail and `@ontrails/permits` installed. You also need an OAuth or OpenID Connect provider, called the issuer below. Trails verifies its tokens and runs the client side of sign-in. It does not issue tokens, host a sign-in page or manage users.

## Collect the issuer's settings

| Setting | What it is |
| --- | --- |
| Issuer | The exact issuer URL, such as `https://auth.example.com`. It must use HTTPS |
| Audience | The value the issuer puts in `aud` for tokens meant for your service |
| Scopes | `peak:write`, defined at the issuer with the same spelling as on the trail |

Tokens must be signed with RS256, ES256 or EdDSA and carry `sub`, `exp` and a `scope` claim. If scopes or roles arrive under another name, set `scopesClaim` or `rolesClaim` on the adapter. Set the audience to a value only your service uses. It is what stops a token issued for another service from working on yours.

## Accept its tokens on HTTP

In `bin/http.ts`, replace the static token with the JWT adapter. Remove `createStaticBearerAdapter` and the lines that read `PEAKS_TOKEN`:

```typescript
import { surface } from '@ontrails/hono';
import { resolvePermitFromInput } from '@ontrails/permits';
import { createJwtAdapter } from '@ontrails/permits/jwt';

import { app } from '../src/app.js';

const auth = createJwtAdapter({
  audience: 'https://peaks.example.com',
  issuer: 'https://auth.example.com',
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

The adapter finds the issuer's public keys through its discovery document and checks the signature, issuer, audience and expiry of every token. The permit's `id` is the token's `sub`.

Start the server, get an access token from your issuer, and ask who you are:

```bash
curl -s -w '\n%{http_code}\n' localhost:3000/caller/show \
  -H "Authorization: Bearer $ACCESS_TOKEN"
```

```text
{"data":{"id":"user-42","scopes":["peak:write"]}}
200
```

A token for another audience must fail:

```text
{"error":{"category":"auth","code":"AuthError","message":"Audience mismatch"}}
401
```

[The JWT adapter](../../packages/permits/README.md#built-in-jwt-adapter) covers issuers without discovery, shared-secret tokens, key rotation and what it rejects. To tell clients where to sign in, add the `oauth` option for [HTTP](../../packages/http/README.md#oauth-protected-resource-discovery) or [MCP](../surfaces/mcp-http.md#oauth).

## Add login to the CLI

First register a client for the CLI at the issuer:

- A public, native client. It has no secret (`token_endpoint_auth_method: none`, `application_type: native`), because anyone can read a secret shipped in a CLI.
- The authorization code grant with S256 PKCE, and the redirect URI `http://127.0.0.1/callback`. The port changes on every run, as [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252.html) allows for native apps.
- The device code grant, if people sign in over SSH or without a browser.
- Refresh tokens, if sign-in should outlast one access token.

Describe that client in `src/auth.ts`:

```typescript
import { authLogin } from '@ontrails/permits';

export const identity = authLogin({
  adapter: 'jwt',
  audience: 'https://peaks.example.com',
  issuer: 'https://auth.example.com',
  login: {
    clientId: 'my-app-cli',
    grantTypes: [
      'authorization_code',
      'refresh_token',
      'urn:ietf:params:oauth:grant-type:device_code',
    ],
    redirectUris: ['http://127.0.0.1/callback'],
    resource: 'https://peaks.example.com',
    scopes: ['peak:write', 'offline_access'],
  },
});
```

`resource` is the HTTPS address of your service, sent to the issuer with the request. It is separate from `audience`, even when both have the same value. List only the grants the client is registered for.

Add it in `src/app.ts`, beside the modules you already pass to `topo()`:

```typescript
import { identity } from './auth.js';

export const app = topo('my-app', caller, hello, peak, peaks, identity);
```

`authLogin` adds an `auth` resource that verifies tokens, and the trails `auth.login`, `auth.logout` and `auth.status`, which exist only on the CLI. The topo now holds the verifier, so remove `createJwtAdapter` and the `resources` line from `bin/http.ts`. Both surfaces then use one configuration.

Sign in:

```bash
bun bin/cli.ts login
```

This opens a browser. On a machine without one, or with `--device`, it prints a code to approve elsewhere:

```text
Visit https://auth.example.com/activate
Enter code WDJB-MJHT
Waiting for approval in your browser...
Signed in successfully.
{
  "audience": "https://peaks.example.com",
  "clientId": "my-app-cli",
  "expiresAt": 1798313336656,
  "issuer": "https://auth.example.com",
  "scopes": [
    "peak:write"
  ],
  "storage": "file"
}
```

`bun bin/cli.ts auth status` reports the stored sign-in, with its subject, scopes and expiry. Neither command prints a token. The [CLI package](../../packages/cli/README.md#app-sign-in) describes every command, how a flow is chosen and how to turn off the `login` and `logout` shortcuts.

### Know where the token is kept

The token goes into the operating system's keychain, and `storage` is `keychain`. If the system has no keychain service, it goes into a file that only your user can read, under `~/.local/share/trails/credentials`, and `storage` is `file`. A locked or denied keychain is an error, not a reason to use the file.

`bun bin/cli.ts logout` asks the issuer to revoke the tokens where it supports that, and clears the local copy either way. If the keychain cannot be reached, it clears the file and then fails with a message that says what was not cleared. Treat that as an incomplete sign-out, and run it again when the keychain is available. [Credential storage](../../packages/permits/README.md#cli-credential-storage) has the full rules.

## Call the service as that person

Signing in does not change who local commands run as. `bun bin/cli.ts caller show` still reports `null`, because that command runs the trail on your machine. The stored token is for calls to the service.

Install `@ontrails/client`, compile the lock, and [generate a contract](../../packages/client/README.md#generate-a-contract) from it into `src/generated/client.ts`. Then create `bin/remote.ts`:

```typescript
import { createClient, fetchTransport } from '@ontrails/client';
import { createStoredCredentialSource } from '@ontrails/permits';
import { createCredentialsStore } from '@ontrails/permits/credentials';

import { contract } from '../src/generated/client.js';

const client = createClient({
  contract,
  transport: fetchTransport({
    baseUrl: 'https://peaks.example.com',
    credential: createStoredCredentialSource({
      credentials: createCredentialsStore(),
      key: {
        audience: 'https://peaks.example.com',
        clientId: 'my-app-cli',
        issuer: 'https://auth.example.com',
      },
      loginCommand: 'my-app login',
      resource: 'https://peaks.example.com',
    }),
  }),
});

const added = await client.call('peak.add', {
  elevationM: 3213,
  id: 'glacier',
  name: 'Glacier Peak',
});
console.log(added.isOk() ? added.value : added.error.message);
```

The key must match the values in `src/auth.ts`, so a token stored for one issuer is never sent for another. The source refreshes a token that is about to expire. Signed in, `bun bin/remote.ts` prints the new peak. Signed out, it prints `No permit provided`. To offer every remote trail as a command, see [Run remote commands](../../packages/client/README.md#run-remote-commands).

## Keep local commands working

An app with an `auth` resource has a way to verify callers, so its CLI and stdio MCP server stop accepting permits that are only stated. `--permit` and `launchCredentials: { permit }` now fail. The scaffolded CLI says:

```text
Error: --permit is disabled by host policy (derived:auth-resource-declared). This host has no token option. Its author can add one, or allow stated permits up to a limit with assertedKinds.
```

Choose one:

- **Present a token.** Add `tokenPreset()` from `@ontrails/cli` to `presets` in `bin/cli.ts` and pass `--token`. For automation, read the token from the environment with `launchCredentials: { token: process.env['MY_APP_TOKEN'] }`, which stays out of shell history. An invalid token there fails every command.
- **Allow stated permits, up to a limit.** Pass `assertedKinds: { allow: true, maxScopes: ['peak:write'] }` to `surface()`. Scopes outside the list are dropped. Do this only in an entry file for operators on a trusted machine. Network surfaces refuse stated permits whatever you set.

## When something goes wrong

- **`Audience mismatch` or `Issuer mismatch`** The token is for another service, or the issuer URL differs. The issuer must match exactly, including a trailing slash. Correct the setting. Do not remove the check.
- **`Unable to verify token signature or issuer keys`** The server cannot fetch the issuer's keys, or none of them signed this token. Check that the discovery document and its `jwks_uri` answer over HTTPS without redirects.
- **`Login requires a person. Supply a workload credential for unattended execution.`** `login` ran in CI or without a terminal. Give automation its own token.
- **`This client is not registered for device authorization.`** There is no usable browser, and `grantTypes` lacks the device code grant. Register it at the issuer and list it.

For anything else, see [Troubleshooting](troubleshooting.md#permits).

## Where to go next

- [Permits](../../packages/permits/README.md#permits-and-scopes) lists the fields of a permit and how the JWT adapter fills in `actors`.
- [ADR-0056](../adr/0056-permits-as-oauth-resource-server.md) and [ADR-0060](../adr/0060-cli-credentials-and-app-login.md) record why Trails verifies tokens and leaves issuing them to a provider.

Where this comes from: `packages/permits/src/adapters/jwt.ts`, `auth-login.ts`, `login/`, `credentials/` and `reconcile.ts`, `packages/cli/src/login-host.ts`, and their tests.
