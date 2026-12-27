---
description: Find the error message or behavior you are seeing in a Trails app, learn why it happens, fix it and confirm the fix, from creating an app to Warden.
---

# Troubleshooting

Search this page for the text on your screen. Each entry gives the message, the cause, the fix and a way to confirm it, so you leave with the problem gone or with what you need to report it.

The entries use the app from [Getting Started](../start/getting-started.md), with its trails `hello` and `peak.show`. Where an entry needs a third trail, it is `ascent.record`, which records a climb. Run the commands from the app's root directory, the one that holds `src/app.ts`. Repeated paths and stack traces are left out of the output.

## Creating and installing

### `Error: No permit provided` from a `trails` command

```text
Error: No permit provided
  Required scopes: project:write
  Grant with: --permit '{"actors":[],"id":"<caller-id>","scopes":["project:write"]}'
```

**Why:** `trails` commands that write files, compile or run a trail need a [permit](../lexicon.md#permit), which names who is acting and what they may do. `Error: Missing scopes: topo:write` means you passed one, but without the scope this command needs. Both exit with code 4.

**Fix:** Run the command again with the `--permit` value from the message. Replace `<caller-id>` with any name for yourself, such as `local-dev`. The scope differs by command, so copy it from the message each time.

**Confirm:** The command prints its result. `echo $?` straight after it prints `0`.

### `trails: command not found`, or `Cannot find module '@ontrails/...'`

You may see any of these:

```text
/usr/bin/bash: line 1: trails: command not found
error: could not determine executable to run for package trails
error: Cannot find module '@ontrails/testing/established' from '/home/you/my-app/__tests__/examples.test.ts'
```

**Why:** The app's dependencies are not installed. `create` and `add surface` edit `package.json` but do not install anything. Without a local copy, `bunx trails` downloads an unrelated npm package named `trails`, which has no command to run. `bun bin/cli.ts` can still work, because Bun fetches missing packages when the app has no `node_modules`.

**Fix:** Run `bun install` in the app. Run it again after each `trails add surface`.

**Confirm:** `bunx trails --version` prints the Trails version, such as `0.9.0`.

## Running tests

### `expect(received).toEqual(expected)`

```text
error: expect(received).toEqual(expected)
  {
-   "elevationM": 4300,
+   "elevationM": 4392,
    "name": "Mount Rainier",
(fail) contract > peak.show > example: Known peak
```

**Why:** The `expected` value of an example does not match what the trail returned. The `(fail)` line names the trail and the example. Lines with `-` come from the example and lines with `+` from the trail.

**Fix:** Decide which one is right. Correct the implementation if the behavior changed by accident, or the example if you meant to change it. If only part of the output matters, use a [partial match](testing.md#choose-how-strictly-an-example-checks).

**Confirm:** `bun test` reports `0 fail`.

### `Expected Result.ok(), received Result.err()`

```text
error: Expected Result.ok(), received Result.err(): ValidationError: Output validation failed: elevationM: Invalid input: expected number, received string
```

**Why:** An example expected success and the trail returned an error. The text after the second colon is the real cause. `Output validation failed` means the implementation returned something its `output` schema does not allow. `InternalError` usually means that code inside the implementation threw.

**Fix:** For `Output validation failed`, fix the field that is named, or the schema if the schema is wrong. For `InternalError`, fix the code that threw, and return a `Result.err()` with a specific class for any failure you expect. See [Results and errors](../concepts/results-and-errors.md#return-an-error). If the example is meant to fail, give it `error: 'NotFoundError'` in place of `expected`.

**Confirm:** `bun test` reports `0 fail`.

### `Duplicate trail ID: "peak.show"`

```text
ValidationError: Duplicate trail ID: "peak.show"
```

**Why:** Two trails in one [topo](../lexicon.md#topo) have the same ID, often because a file was copied to start a new trail. The app cannot load, so every command and test fails with this message.

**Fix:** Change the first argument of `trail()` in the copied file.

**Confirm:** `bun bin/cli.ts --help` lists both commands.

## Compiling and the lock

### `trails.lock is stale`

```text
Error: trails.lock is stale. Run `trails compile` to refresh it.
```

**Why:** [`trails.lock`](../lexicon.md#trailslock) describes the app as it was at the last compile, and the source has changed since. `trails warden` reports the same thing under `### Drift`, and fails even when it counts no errors or warnings. `Error: No committed trails.lock found` from `trails validate` means that the app has never been compiled.

**Fix:** Compile, then commit the lock with the source change:

```bash
bunx trails compile --permit '{"actors":[],"id":"local-dev","scopes":["topo:write"]}'
```

**Confirm:** `bunx trails validate` prints `"stale": false`.

### `Topo contains 1 breaking change(s)`

```text
Error: Topo contains 1 breaking change(s). Revert the change, or rerun with --force to accept it.
- trail peak.show: Output field "elevationM" removed
A version entry keeps an old input or output for callers that ask for that version. The compile still needs --force, because a caller that names no version gets the new contract.
```

**Why:** The source would break callers of the contract in the lock. Renaming an output field does this, and so does removing a trail from the topo or [requiring a scope](permits.md#update-the-lock) on a trail that was public.

**Fix:** Choose one:

- If you did not mean to change the contract, revert the edit.
- If existing callers must keep working, keep the old version beside the new one. Undo the schema edit first, because `trails revise` copies the schemas it finds. It stops if they differ from the lock. Run it with the `version:write` scope, make your edit, and then compile with `--force`:

  ```bash
  bunx trails revise peak.show --permit '{"actors":[],"id":"local-dev","scopes":["version:write"]}'
  ```

  It sets `version: 2` and adds the current schemas as version 1. The `transpose` functions it writes pass data through unchanged, so edit them to convert between the two shapes. Give version 1 an example, or Warden warns that it has none. [Packlist](../../examples/packlist/README.md#the-versioning-walkthrough) shows a finished one. The compile needs `--force` even now, because a caller that names no version gets the new shape. A caller that asks for version 1 is not affected.
- If nobody depends on the old contract, add `--force` to the compile command.

The lock records each break you accept with `--force`, and Warden reports the record as a `pending-force` warning. The warning does not fail `trails warden` unless you pass `--strict`. No command clears it.

**Confirm:** `trails compile` prints a hash, and `bunx trails validate` prints `"stale": false`.

### `Git conflict markers in trails.lock`

```text
Error: Git conflict markers in trails.lock. Resolve the conflicts in your source files and leave the lock unstaged, then run `trails resolve` to rebuild it from both sides. Do not delete a committed lock: source cannot reconstruct its force audit history. If this is a copy, such as a baseline directory, replace it with the original lock.
```

**Why:** Both sides of a merge or rebase changed the lock. `trails compile` will not overwrite it, because the lock can hold a record of accepted breaking changes.

**Fix:** Resolve the conflicts in your source files first. Leave the lock conflicted and unstaged, because the next command reads both sides from Git:

```bash
bunx trails resolve --permit '{"actors":[],"id":"local-dev","scopes":["topo:write"]}'
```

If the command fails, do not stage the lock. Staging it discards the two sides that the next attempt needs. Fix what the error names and run the command again. If you have already staged the lock, follow [Trails Lock Recovery](../contributing/trails-lock-recovery.md).

**Confirm:** Review the change with `git diff trails.lock`, and check that `bunx trails validate` prints `"stale": false`. Then run `git add trails.lock` and finish the merge.

### `Topo validation failed with 1 issue(s)`

```text
Error: Topo validation failed with 1 issue(s):
- Composes "peak.show" which is not in the topo (trip.plan)
```

**Why:** One trail refers to something the topo does not contain. The app, `bun test`, `trails compile` and Warden each name every problem.

**Fix:** The trail in parentheses holds the reference. Correct a misspelled ID, or import the missing module in `src/app.ts` and pass it to `topo()`. Signals need this too: a missing one reads `Trail fires signal "ascent.logged" which is not in the topo`.

**Confirm:** The compile succeeds, and Warden no longer reports `topo-load`.

### `No Trails app entry point found`

```text
Error: No Trails app entry point found. Expected src/app.ts or apps/*/src/app.ts. Use --module to specify the path.
```

**Why:** The command ran outside the app. `trails wayfind` says `No wayfinder TopoGraph artifact found` instead, and `trails warden` fails with `topo-load: No Trails app could be loaded`. The first line of Warden's report names the directory it used:

```text
Selection: standalone-app (cwd) at /home/you
```

**Fix:** Change to the app's root. At the root of a workspace, choose an app by name. Compiling there without one fails with `Workspace compile requires one app and never fans out. Choose: --app my-app.`

**Confirm:** The `Selection:` line from `bunx trails warden` ends with your app's path.

## Running the CLI

### `error: unknown command`

```text
error: unknown command 'peak'
```

**Why:** The CLI has no command for that trail. Either the trail is not in the topo, it is marked `visibility: 'internal'`, or the name is misspelled. For a near miss, the CLI adds a suggestion such as `(Did you mean show?)`.

**Fix:** Import the trail's module in `src/app.ts` and pass it to `topo()`. Creating a file in `src/trails/` does not register it. If the trail is there, look for a `visibility` field. Remember that the dots in an ID become spaces: `peak.show` is `peak show`.

**Confirm:** `bun bin/cli.ts --help` lists the command. For an exported trail that no topo contains, `bunx trails warden` reports `dead-public-trail`. That warning goes away too.

### `Error: Internal error`

```text
Error: Internal error
```

**Why:** The trail failed with an `InternalError`, or its code threw. The exit code is 8. HTTP answers 500 with `Internal server error`. The real message is hidden because callers [should not see it](../concepts/results-and-errors.md#know-what-callers-can-see).

**Fix:** Run the trail from a small script, which prints the original error and its stack. Save this as `check.ts` in the app's root, with the ID and input that failed:

```typescript
import { run } from '@ontrails/core';

import { app } from './src/app.js';

const result = await run(app, 'peak.show', { id: 'rainier' });
console.log(result.isErr() ? result.error : result.value);
```

Run it with `bun check.ts`, fix what it reports, and delete it. If a caller could act on the failure, return a specific error class instead of throwing. See [Choose the error class](../concepts/results-and-errors.md#choose-the-error-class).

**Confirm:** The original command succeeds, or prints the specific error you now return.

### `trails run` says it reads a field itself

```text
$ bunx trails run peak.show '{}' --permit '{"actors":[],"id":"local-dev","scopes":["trails:run"]}'
Error: trails run reads "id" itself, so "peak.show" did not receive that field. Wrap the trail's whole input: {"input":{"id": …}}.
```

**Why:** `trails run` has fields of its own: `id`, `app`, `module`, `rootDir` and `input`. When your trail has a field with one of those names, the two can be confused. On the command line, `trails run peak.show '{"id":"rainier"}'` works, because the argument already names the trail. The command stops for the other names, and an MCP call to `trails_run` always needs the wrapper.

**Fix:** Put the trail's whole input under `input`:

```bash
bunx trails run peak.show '{"input":{"id":"rainier"}}' --permit '{"actors":[],"id":"local-dev","scopes":["trails:run"]}'
```

To pass a field that is itself named `input`, nest it: `{"input":{"input":"…"}}`.

**Confirm:** The output contains `"trailId": "peak.show"` and the peak under `"value"`.

## MCP clients

### The client reports invalid JSON or drops the connection

Run the server by hand, as [Getting Started](../start/getting-started.md#add-a-second-surface) shows. A line that is not JSON appears among the replies:

```text
looking up rainier
{"result":{"content":[{"type":"text","text":"{\"elevationM\":4392,\"name\":\"Mount Rainier\"}"}],"structuredContent":{"elevationM":4392,"name":"Mount Rainier"}},"jsonrpc":"2.0","id":2}
```

**Why:** The MCP server sends its protocol messages over stdout. A `console.log` in your code writes to the same stream, and so do the debug and info lines of a `createConsoleSink()` that you passed to `observe`. The default logger writes to stderr. How a client reacts depends on the client. The same call also puts extra text into the CLI's output.

**Fix:** Remove the `console.log`, or change it to `ctx.logger` or `console.error`, which both write to stderr. If the line came from a console sink, send the sink to stderr as [the MCP guide shows](../surfaces/mcp.md#when-a-tool-fails).

**Confirm:** Every line the server prints to stdout starts with `{`.

### `Unknown tool: peak_show`

```text
{"result":{"content":[{"type":"text","text":"Unknown tool: peak_show"}],"isError":true},"jsonrpc":"2.0","id":2}
```

**Why:** A tool name starts with the app's name, so `peak.show` in the app `my-app` is `my_app_peak_show`. Renaming the topo renames every tool. Trails marked `visibility: 'internal'` have no tool.

**Fix:** Use the name from the server's `tools/list` reply. If the trail is missing from that list, check it as for [`unknown command`](#error-unknown-command). See [How Trail IDs Map to Tool Names](../surfaces/mcp.md#how-trail-ids-map-to-tool-names).

**Confirm:** Calling the listed name returns a result without `isError`.

### `Forbidden` from MCP over HTTP

```text
HTTP 403
Forbidden
```

**Why:** The server from `@ontrails/mcp/bun` accepts only local hostnames and no browser origins until you list them. The request had another `Host`, or had an `Origin` header.

**Fix:** List what you expect. `allowedHosts` replaces the defaults, so keep `localhost` if you still use it:

```typescript
import { surface } from '@ontrails/mcp/bun';

import { app } from '../src/app.js';

await surface(app, {
  allowedHosts: ['localhost', 'trails.example.com'],
  allowedOrigins: ['http://localhost:5173'],
  port: 3111,
});
```

[Host And Origin Protection](../surfaces/mcp-http.md#host-and-origin-protection) has the exact matching rules.

**Confirm:** The same request returns 200.

## HTTP

### `HTTP route not found` for a trail that exists

```text
$ curl localhost:3000/peak.show
{"error":{"category":"not_found","code":"NotFoundError","message":"HTTP route not found: /peak.show"}}
```

With the right path and the wrong method, the status is 405:

```text
$ curl -X POST localhost:3000/peak/show -d '{"id":"rainier"}'
{"error":{"category":"validation","code":"MethodNotAllowed","message":"HTTP method not allowed: POST /peak/show"}}
```

**Why:** The path or the method is wrong. Dots in the ID become slashes, and the method comes from `intent`: `read` is GET, `write` is POST and `destroy` is DELETE. The `Allow` header of a 405 lists the methods the path has. A 404 with any other message means the trail ran and found nothing.

**Fix:** Use the derived method and path. Send input for a GET in the query, not in the path or body. Send other input as JSON with the header `Content-Type: application/json`, or you get status 415. See [How trail IDs map to paths](../surfaces/http.md#how-trail-ids-map-to-paths).

**Confirm:**

```text
$ curl 'localhost:3000/peak/show?id=rainier'
{"data":{"elevationM":4392,"name":"Mount Rainier"}}
```

### `Failed to start server. Is port 3000 in use?`

```text
error: Failed to start server. Is port 3000 in use?
    code: "EADDRINUSE"
```

**Why:** Another process has the port. Often it is an earlier run of the same app.

**Fix:** Stop the other process, or change `port` in `bin/http.ts`.

**Confirm:** `curl localhost:3000/hello`, with your port, returns `{"data":{"message":"Hello, world!"}}`.

## Permits

### `No permit provided` from your own trail

On the CLI the message has the same form as [the one from `trails`](#error-no-permit-provided-from-a-trails-command), with your trail's scopes. An MCP client sees this:

```text
{"category":"permission","message":"No permit provided","name":"PermitError","retryable":false,"code":-32600,"surface":"mcp"}
```

**Why:** The trail declares `permit: { scopes: [...] }`, and the caller did not supply those scopes.

**Fix:** On the CLI, pass `--permit` with the scopes in the message. If the CLI answers `error: unknown option '--permit'`, its entry file lacks the flag. Add `permitPreset()` from `@ontrails/cli` to `presets` in `bin/cli.ts`, as the scaffold does.

An MCP server on stdio serves one local client, so its entry file grants the permit. `launchCredentials` needs a Trails version newer than `0.9.0`:

```typescript
import { surface } from '@ontrails/mcp';

import { app } from '../src/app.js';

await surface(app, {
  launchCredentials: {
    permit: { actors: [], id: 'local-agent', scopes: ['ascent:write'] },
  },
});
```

Everyone who can start that file gets those scopes, so grant only what the client needs.

**Confirm:** The same call returns the trail's result.

### `HTTP network surface exposes protected trails without a permit resolver`

```text
ValidationError: HTTP network surface exposes protected trails without a permit resolver: ascent.record. Configure resolvePermit with a verifier, or exclude those trails from this surface. A createContext permit is not an identity source on a network surface.
```

**Why:** A trail that requires scopes would be reachable over the network with nothing to check who is calling. The server refuses to start.

**Fix:** If the trail should not be on HTTP, exclude it: `await surface(app, { exclude: ['ascent.*'], port: 3000 })`. Otherwise supply `resolvePermit`. This version accepts one secret token:

```typescript
import { surface } from '@ontrails/hono';
import {
  createStaticBearerAdapter,
  resolvePermitFromInput,
} from '@ontrails/permits';

import { app } from '../src/app.js';

const token = process.env.API_TOKEN;
if (!token) {
  throw new Error('API_TOKEN is required');
}
const auth = createStaticBearerAdapter({
  permit: { actors: [], id: 'operator', scopes: ['ascent:write'] },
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

Add `@ontrails/permits` to the app at the same version as its other `@ontrails/*` packages. For people who sign in, accept tokens from your identity provider as [Sign-in](sign-in.md) shows.

**Confirm:** A call without a token returns 403, one with a wrong token returns 401, and one with `Authorization: Bearer <token>` returns 200.

## Resources and stores

### `Resource "ascent.log" not provisioned in context`

```text
InternalError: Resource "ascent.log" not provisioned in context
```

**Why:** The implementation calls `log.from(ctx)`, but the trail does not declare the [resource](resources.md). The CLI shows this as [`Internal error`](#error-internal-error). The full text appears in `bun test`.

**Fix:** Add `resources: [log]` to the trail.

**Confirm:** `bun test` passes, and `bunx trails warden` no longer reports `resource-declarations`.

### Tests fail on a missing database or setting

```text
error: Expected Result.ok(), received Result.err(): ValidationError: DATABASE_URL is not set
(fail) contract > ascent.record > example: First
```

**Why:** The resource has no `mock`, so running the examples called its real `create`. When the real service is reachable, the tests pass and use it, which can change real data. Warden warns about this as `resource-mock-coverage`.

**Fix:** Add a `mock` that returns an in-memory version. See [Test without the real thing](resources.md#test-without-the-real-thing).

**Confirm:** `bun test` passes with the setting absent, and the `resource-mock-coverage` warning is gone.

### `Internal error` from a Drizzle store

A script like [the one above](#error-internal-error) shows one of these:

```text
InternalError: Drizzle store failed to open database at "/data/none/a.db": Directory "/data/none" does not exist
InternalError: Drizzle store write to table "ascents" violated a uniqueness constraint
InternalError: Store table "ascents" exists without a column for: party. The Drizzle store never alters an existing table. Add the missing columns, then try again.
```

**Why and fix:**

- **Directory does not exist.** The store creates the database file but not its directory. Create the directory.
- **Uniqueness constraint.** A row with that key exists. Store methods throw, and a thrown error always becomes an `InternalError`. Catch it and return it, so that the caller gets the store's own error and exit code 3:

  <!-- ropes-disable-next-line code-block-parse -->
  ```typescript
  implementation: async (input, ctx) => {
    try {
      return Result.ok(await db.from(ctx).ascents.insert(input));
    } catch (error) {
      return Result.err(
        error instanceof TrailsError
          ? error
          : new InternalError('Could not record the ascent')
      );
    }
  },
  ```

- **No column.** You added a field to the store's schema after the database was created. The store creates missing tables but does not alter existing ones. Add the column yourself, for example with `ALTER TABLE ascents ADD COLUMN party REAL NOT NULL DEFAULT 1`. In development you can use a new database file instead.

**Confirm:** Run the command again. It succeeds, or for a duplicate key prints the constraint message in place of `Internal error`.

## Signals and schedules

### A signal fires but nothing happens

The trail that fired the [signal](signals.md) succeeds. The log has one of these warnings, shortened here:

```text
{"category":"log.add","level":"warn","message":"Signal fire skipped","metadata":{"error":"Invalid payload for signal \"ascent.logged\": ..."}}
{"category":"log.add","level":"warn","message":"Signal consumer failed","metadata":{"consumerId":"log.notify","signalId":"ascent.logged","error":"peakId: Invalid input: expected string, received undefined"}}
```

**Why:** A failure in delivery does not fail the trail that fired. `Signal fire skipped` means the payload does not match the signal's schema, so no consumer ran. `Signal consumer failed` means one consumer returned an error, threw, or has an `input` schema that does not accept the payload.

**Fix:** Read `metadata.error`. Correct the payload passed to `ctx.fire()`, or the consumer named in `consumerId`. If there is no warning, check that the consumer declares the signal in `on` and that both are in the topo.

**Confirm:** Run the firing trail again. The warning is gone and the consumer's effect is visible.

### A scheduled trail never runs

The app is running, and a trail with `on: [schedule(...)]` stays silent. There is no message.

**Why:** A schedule on a trail is a declaration. The CLI, MCP and HTTP surfaces do not run schedules. Something has to start a schedule runtime.

**Fix:** Add an entry file such as `bin/schedules.ts` and keep it running. [Schedules](schedules.md) builds one step by step:

```typescript
import { createScheduleRuntime } from '@ontrails/core';

import { app } from '../src/app.js';

const runtime = createScheduleRuntime(app, {
  onRun: (record) => {
    console.log(record.trailId, record.status);
  },
});
const started = await runtime.start();
if (started.isErr()) {
  throw started.error;
}
```

On Cloudflare, the [Workers host](../../adapters/cloudflare/README.md#schedules--cron-triggers-for-core-schedule-sources) runs schedules. [Lookout](../../examples/lookout/README.md#the-activation-model-plainly) is a complete app built on them.

**Confirm:** With a cron of `* * * * *`, `bun bin/schedules.ts` prints the trail's ID and `ok` within a minute.

## Warden

`trails warden` names the rule and the file for each finding, and most findings include a `Next:` line that says what to do. The cases that need more than that are above: [a topo it cannot check](#topo-validation-failed-with-1-issues), [a failure with no errors](#trailslock-is-stale) and [the wrong directory](#no-trails-app-entry-point-found). For anything else, read the [Warden guide](warden.md).

## Still stuck

Report it as a [GitHub issue](https://github.com/outfitter-dev/trails/issues). Search the open issues for your message first. Include:

- The exact command and its complete output, as text. For `Internal error`, include the output of [`check.ts`](#error-internal-error).
- The versions from `bunx trails --version` and `bun --version`, your operating system, and the `@ontrails/*` entries from `package.json`.
- The smallest trail that shows the problem, and what you expected. A new app from `trails create` with one changed file is ideal.
- For lock and Warden problems, the output of `bunx trails validate`.

Issues are public. Remove tokens, permits from real systems and private paths before you post.

## Where this comes from

Each message was reproduced in an app from the current scaffold. The wording lives in the source: `packages/core/src/topo.ts`, `validate-topo.ts`, `execute.ts` and `transport-error-map.ts`, `packages/testing/src/assertions.ts`, `packages/http/src/build.ts`, `packages/mcp/src/`, `adapters/drizzle/src/runtime.ts` and `apps/trails/src/trails/`.
