# @ontrails/client

Turn a committed Trails app lock into a TypeScript client. The generated module describes each trail's current input, output and remote bindings. Your application chooses the host and supplies credentials when it makes a call.

## Generate a contract

Install `@ontrails/client` and its Zod peer in the consuming app. Use the Trails CLI from the same release. From a project containing the [Junction lock](../../examples/junction/trails.lock), run the following command.

```sh
trails client generate --lock ./trails.lock --out ./src/generated/client.ts --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
```

Add `--dry-run` to inspect the planned write. Paths must stay inside the selected project root. Regeneration checks the previous file's checksum and refuses to overwrite a manual edit. Keep application code outside the generated file. Regenerate after recompiling the lock and review the diff alongside the lock change.

## Call a trail

The generated contract types both transports. For example, a Junction operator can ask for one page of failed deliveries.

```ts
import { createClient, fetchTransport } from '@ontrails/client';
import { contract } from './src/generated/client.js';

const client = createClient({
  contract,
  transport: fetchTransport({
    baseUrl: 'http://127.0.0.1:3000/api',
    credential: () => process.env.JUNCTION_TOKEN,
  }),
});

const page = await client.call('delivery.list', { limit: 5, status: 'failed' });
if (page.isErr()) {
  console.error(page.error.category, page.error.message);
} else {
  console.log(page.value.items.length);
}
```

`limit` comes from the pagination layer. The generated input places it alongside the trail's own `status` field. One call makes at most one request and returns one page. The server checks the caller's permit. The local generation permit never grants access to a remote trail.

For JSON-RPC, import `webSocketTransport` and replace the transport with `webSocketTransport({ url: 'wss://example.test/rpc' })`. Each call opens a socket using the Trails subprotocol. A host that can set upgrade headers may supply `createSocket` for authentication. Browser WebSocket clients can call public trails. Browser callers that need a bearer token should use the fetch transport. Keep credentials out of URLs.

Pass `{ signal: controller.signal }` as the third argument to `call` to cancel a request. The client reports cancellation locally and asks a connected RPC server to cancel. A cancelled or interrupted write can already have taken effect. Check its outcome before considering another attempt.

### Preview a write

Pass `{ dryRun: true }` as the third argument to run a write without making a change.

```ts
import { createClient, fetchTransport } from '@ontrails/client';
import { contract } from './src/generated/client.js';

const client = createClient({
  contract,
  transport: fetchTransport({ baseUrl: 'http://127.0.0.1:3000/api' }),
});

const preview = await client.call(
  'event.replay',
  { id: 'evt_1' },
  { dryRun: true }
);
```

The client sends nothing unless the generated contract says the trail supports dry run and the transport can ask for one. `fetchTransport` can. `webSocketTransport` cannot yet. When the response does not confirm the dry run, the call fails with a `ConflictError` whose `context.reason` is `dry_run_unconfirmed`, because the server may have made the change. Do not send the request again before checking. A browser on another origin can read the confirmation only if the host lists `x-trails-dry-run` in `Access-Control-Expose-Headers`.

## Run remote commands

Install the optional `@ontrails/cli` peer for `@ontrails/client/cli`. This example uses `@ontrails/commander` to parse arguments and render results.

```ts
import { defaultOnResult } from '@ontrails/cli';
import { fetchTransport } from '@ontrails/client';
import { deriveRemoteCliCommands } from '@ontrails/client/cli';
import { toCommander } from '@ontrails/commander';
import { contract } from './src/generated/client.js';

const commands = deriveRemoteCliCommands({
  contract,
  include: ['event.list', 'event.replay'],
  onResult: defaultOnResult,
  transport: fetchTransport({
    baseUrl: 'http://127.0.0.1:3000/api',
    credential: () => process.env.JUNCTION_TOKEN,
  }),
}).unwrap();

await toCommander(commands, { name: 'junction-remote' }).parseAsync(
  process.argv
);
```

Each command uses the locked route and aliases, derives standard positional arguments and flags from the request schema, and sends one call to the chosen transport. Omit `include` to expose every route shared by the CLI and that transport. A missing requested route or a field that conflicts with a reserved flag fails derivation. The CLI leaves defaults, permits and resource access to the host. Regenerate the contract when the declaration changes.

Programmatic callers can leave out `onResult` and inspect the `Result` from `command.execute`. Use `defaultOnResult` with Commander to preserve structured errors and exit codes. A denied call with `--json` prints a permission error on stderr and exits with code 4. Remote commands support current-version calls, cancellation, and `--dry-run` on [writes that support it](#preview-a-write). They reject local execution context, permit overrides, historical versions and automatic page iteration. See the [runnable Junction commands](../../examples/junction/README.md#remote-cli).

### Use the stored sign-in

An app that offers `<app> auth login` stores the signed-in credential through its `credentials` resource. Pass `createStoredCredentialSource` from `@ontrails/permits` as the transport's `credential` to send that credential from a remote CLI. The source refreshes the token shortly before it expires and stores the rotated credential.

```ts
import { fetchTransport } from '@ontrails/client';
import { createStoredCredentialSource } from '@ontrails/permits';
import { createCredentialsStore } from '@ontrails/permits/credentials';

const credential = createStoredCredentialSource({
  credentials: createCredentialsStore({ service: 'dev.ontrails.credentials' }),
  key: {
    audience: 'https://junction.example.com',
    clientId: 'junction-cli',
    issuer: 'https://issuer.example.com',
  },
  loginCommand: 'junction auth login',
  resource: 'https://junction.example.com/api',
});
const transport = fetchTransport({
  baseUrl: 'https://junction.example.com/api',
  credential,
});
```

Use the same issuer, audience, client and protected resource as the app's `auth` resource, so a credential stored for one issuer is never sent to another. Signed out, calls go out without a credential and the host decides. A credential that has expired and cannot be refreshed fails the call with a `PermitError` that names the login command. The fetch transport also accepts a credential function that returns a `Result`, and passes the call's abort signal to it.

Trails the lock declares `permit: 'public'` carry that fact in the generated contract. The fetch transport calls them without reading the credential, so a signed-in caller stays anonymous where no permit is needed. Scoped and undeclared trails carry no hint and receive the credential. The host still makes every permit decision.

## Detect drift

The build-time entrypoint `@ontrails/client/generate` exports `generateClient(lock)` for in-memory generation and `deriveClientContract(lock)` for reading the manifest from a decoded lock. Both return a `Result`. Install the optional `@ontrails/topography` peer to import it yourself. The Trails CLI already has it, so `trails client generate` needs nothing more. Keep this entrypoint out of browser bundles.

A host may publish its manifest separately. Compare it with `compareContract(contract.manifest, serverManifest)` to see missing, changed and unexpected trail IDs. Pass the server manifest to `createClient` as `serverManifest` to block mismatched calls with a `ConflictError` whose `context.reason` is `contract_mismatch`. An aggregate mismatch can reflect changes outside the callable set. Without an explicit manifest, the client makes no freshness assertion or discovery request.

## Supported contracts

Generation requires one v5 app lock with a verified graph hash and library exclusions. It skips internal, draft and activation-only trails and honors surface restrictions. It uses the current trail version, canonical routes and declared layer inputs. If the wire name of a layer field depends on attachment order or property order, generation fails because the lock sorts both. Rename the overlapping fields before regenerating. Deployment-specific routes and fields supplied by a named principal boundary need additional evidence.

Use JSON data with object inputs. Supported shapes include primitives, literals, enums, arrays, objects, unions expressed with `anyOf` and unconstrained values. The generator reports a schema path for unsupported shapes such as references, open request objects and ambiguous blob responses. HTTP query fields must have an unambiguous scalar encoding. An empty list and an omitted query parameter share the same wire representation, so use a JSON body or an RPC-only trail for array inputs. The lock can omit runtime refinements. The host still validates every request.

See the [Junction walkthrough](../../examples/junction/README.md#typed-client) for a working consumer and [its drift check](../../examples/junction/__tests__/client-contract.test.ts) for a build-time verification example.
