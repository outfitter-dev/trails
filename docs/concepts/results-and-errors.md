---
description: How a trail reports success and failure, which error class to return, how failures compose and recover, and what each surface shows the caller.
---

# Results and Errors

A trail's [implementation](../lexicon.md#implementation) returns a `Result`: `Result.ok(value)` when it worked, `Result.err(error)` when it did not. You choose the error class once. The class decides the CLI exit code, the HTTP status, the JSON-RPC code, and whether a caller should try again. No surface code is needed.

## Return an error

This trail looks up stock and returns a `NotFoundError` when the item is unknown.

```typescript
import { NotFoundError, Result, trail } from '@ontrails/core';
import { z } from 'zod';

const stock = new Map([['tent', 2]]);

export const check = trail('stock.check', {
  examples: [
    {
      expected: { item: 'tent', left: 2 },
      input: { item: 'tent' },
      name: 'In stock',
    },
    {
      error: 'NotFoundError',
      input: { item: 'kayak' },
      name: 'Unknown item',
    },
  ],
  implementation: (input) => {
    const left = stock.get(input.item);
    if (left === undefined) {
      return Result.err(
        new NotFoundError(`No item named "${input.item}"`, {
          context: { item: input.item },
        })
      );
    }
    return Result.ok({ item: input.item, left });
  },
  input: z.object({ item: z.string() }),
  intent: 'read',
  output: z.object({ item: z.string(), left: z.number() }),
});
```

Asking for a kayak now fails the same way everywhere:

| Surface | What the caller gets |
| --- | --- |
| CLI | `Error: No item named "kayak"` on stderr, exit code 2 |
| HTTP | Status 404 with `{ "error": { "category": "not_found", "code": "NotFoundError", "message": "No item named \"kayak\"" } }` |
| MCP | A tool result with `isError: true`, and the category, class name and code under `_meta["ontrails/error"]` |
| RPC | A JSON-RPC error with code `-32001` and the category, class name and `retryable` flag in `data` |

The second example is also a test. `testAll(app)` runs the trail with that input and checks the class name in `error`. See [Testing](../guides/testing.md).

Three rules follow from this:

- **Return errors, do not throw them.** A thrown error is still caught, but it becomes an `InternalError`. That is true even if you throw a `NotFoundError`: the caller sees exit code 8 or status 500, and no detour runs. The thrown error is kept as its `cause`. The [warden](../lexicon.md#warden) reports a throw as `no-throw-in-implementation`.
- **Do not check input again.** Input is validated before your implementation runs. Bad input returns a `ValidationError` and your code is never called.
- **Return a `TrailsError` class, not a plain `Error`.** A plain `Error` has no category, so every surface treats it as an internal failure. The warden reports it as `no-native-error-result`.

## Choose the error class

Pick the most specific class that is true. Each one belongs to a category, and the category sets the codes. This table is generated from the code:

<!-- error-taxonomy:start -->
<!-- GENERATED: in the Trails repository, run `bun run error-taxonomy:sync`; check with `bun run error-taxonomy:check`. Variant: category. -->

| Category | CLI Exit | HTTP | JSON-RPC | Retryable | Fixed Classes |
| --- | --- | --- | --- | --- | --- |
| `validation` | 1 | 400 | -32602 | No | `ValidationError`, `AmbiguousError` |
| `not_found` | 2 | 404 | -32001 | No | `NotFoundError`, `VersionNotSupportedError` |
| `conflict` | 3 | 409 | -32603 | No | `AlreadyExistsError`, `ConflictError` |
| `permission` | 4 | 403 | -32600 | No | `PermissionError`, `PermitError` |
| `timeout` | 5 | 504 | -32603 | Yes | `TimeoutError` |
| `rate_limit` | 6 | 429 | -32603 | Yes | `RateLimitError` |
| `network` | 7 | 502 | -32603 | Yes | `NetworkError` |
| `shift` | 10 | 503 | -32603 | Yes | `WorkspaceShiftError` |
| `internal` | 8 | 500 | -32603 | No | `AssertionError`, `InternalError`, `DerivationError`, `RecoverableCompletionError` |
| `auth` | 9 | 401 | -32600 | No | `AuthError` |
| `cancelled` | 130 | 499 | -32603 | No | `CancelledError` |

Dynamic classes:

- `RetryExhaustedError` inherits category and surface codes from its wrapped `TrailsError`; retryable is always No.
<!-- error-taxonomy:end -->

If two seem to fit, these are the usual questions:

- **Who is the caller, or what may they do?** `AuthError` means we do not know who they are. `PermissionError` means we know and the answer is no. `PermitError` is the framework's own check of a trail's [permit](../lexicon.md#permit), so you rarely return it yourself.
- **Is it bad input, or a bad moment?** `ValidationError` means the same input will always fail. `ConflictError` means the input is fine but the current state does not allow it.
- **Is it your fault or an upstream's?** `NetworkError` means a service you depend on could not be reached. `InternalError` is a bug or an unexpected state on your side. Its message is hidden from callers.

The classes you return from a trail take a message and an options object with `cause` and `context`. `cause` keeps the original error for logs. `context` holds structured details, and [some callers can see it](#know-what-callers-can-see). `RateLimitError` also takes `retryAfter`, in seconds.

## Work with a `Result`

`isOk()` and `isErr()` narrow the type, so `value` and `error` are only available where they exist. `match()` handles both sides at once.

```typescript
const message = result.match({
  err: (error) => `Failed: ${error.message}`,
  ok: (value) => `Found ${value.left}`,
});
```

| Method | Use it to |
| --- | --- |
| `map(fn)` | Change the value and leave an error alone |
| `flatMap(fn)` | Run a next step that can also fail |
| `mapErr(fn)` | Change the error and leave a value alone |
| `unwrapOr(fallback)` | Get the value, or a default |
| `unwrap()` | Get the value, or throw the error. Keep this for tests and scripts |
| `Result.combine(results)` | Turn a list of results into one result with a list of values, or the first error in the list |

Three helpers turn code that throws into a `Result` for you. `Result.fromFetch(url)` returns a `NetworkError` for a failed connection and maps 400, 401, 403, 404, 408, 409, 422, 429, 502, 503 and 504 to the matching class. A 503 becomes a `NetworkError`, and a 408 becomes a `TimeoutError`, so both are retryable. Any other error status becomes an `InternalError`, which is not. `Result.fromJson(text)` returns a `ValidationError` for invalid JSON. `Result.toJson(value)` returns an `InternalError` for a value that cannot be serialized.

For any other library that throws, catch at the call and return the class that describes what happened:

```typescript
try {
  return Result.ok(await client.load(input.id));
} catch (error) {
  return Result.err(
    new NetworkError('The catalog did not answer', {
      cause: error instanceof Error ? error : new Error(String(error)),
    })
  );
}
```

## Pass on an error from another trail

`ctx.compose()` returns the other trail's `Result`. When it failed, return it as it is. The caller then gets the original category and codes.

```typescript
const current = await ctx.compose(check, { item: input.item });
if (current.isErr()) {
  return current;
}
```

Wrapping it in a new `InternalError` would turn a clear 404 into a 500. Wrap only when the original would mislead the caller, and pass the original as `cause`. The warden reports a rewrap that adds nothing as `no-redundant-result-error-wrap`.

## Recover with a detour

A [detour](../lexicon.md#inside-trail-declarations) is a recovery path you declare on the trail. When the implementation returns an error of the class named in `on`, `recover` runs and its `Result` takes the place of the failed one.

```typescript
declare const fetchQuote: (
  input: { postcode: string },
  ctx: TrailContext
) => Promise<Result<{ cents: number }, TrailsError>>;

export const quote = trail('shipping.quote', {
  detours: [
    {
      maxAttempts: 3,
      on: NetworkError,
      recover: async ({ attempt, input }, ctx) => {
        await Bun.sleep(200 * 2 ** (attempt - 1));
        return fetchQuote(input, ctx);
      },
    },
  ],
  implementation: (input, ctx) => fetchQuote(input, ctx),
  input: z.object({ postcode: z.string() }),
  output: z.object({ cents: z.number() }),
});
```

What to know before you write one:

- **The framework does not run the implementation again.** `recover` has to do the work. Here both call the same `fetchQuote` function. It must return a `Result` whose error is a `TrailsError`, which the types enforce.
- **There is no built-in wait.** Add your own delay, as above, if the attempts should be spaced out.
- **One attempt is the default and five is the limit.** A higher `maxAttempts` is lowered to five and logged as a warning.
- **The first match in the list wins.** Matching uses `instanceof`, so put specific classes before broad ones. The warden reports a detour that can never run as `unreachable-detour-shadowing`.
- **Only one detour runs.** If `recover` returns an error of the same class, the next attempt starts. If it returns any other error, that error is the result and no other detour is tried.
- **A recovered value is still checked** against the trail's `output` schema.

When every attempt fails, the caller gets a `RetryExhaustedError`. It keeps the category of the last error, so a `NetworkError` still becomes exit code 7 or status 502. It always reports `retryable: false`, because the trail has already tried.

[Junction](../../examples/junction/README.md) has a complete detour with backoff, and [`testDetours`](../guides/testing.md#testdetoursgraph) checks that the declarations on a topo are sound.

## Know what is retried for you

`retryable` is advice to whoever called the trail. Nothing in the framework retries a trail because of it, with one exception: the [Cloudflare host](../../adapters/cloudflare/README.md) uses it to decide what to do with a message or a scheduled run.

| Where the trail runs | What happens when it returns an error |
| --- | --- |
| CLI, HTTP, MCP, RPC | The error is returned. The caller decides |
| Cloudflare queue | A retryable error sends the message back to be retried, after `retryAfter` when it is a `RateLimitError`. Any other `TrailsError` is recorded and the message is acknowledged, so it does not reach your dead-letter queue. That includes `RetryExhaustedError`. A plain `Error` is retried |
| Cloudflare schedule | The run fails. When every failure is a non-retryable `TrailsError`, the host asks Cloudflare not to retry |
| [Signal](../guides/signals.md) consumer | The failure is logged and traced. The signal is not delivered again, and the trail that fired it still succeeds |

To retry a single call inside an implementation, use `retry(fn, options)` from `@ontrails/core`. It makes up to three attempts with growing, randomized waits, and it stops at once on an error that is not retryable. It does not read `retryAfter`.

## Know what callers can see

Error messages reach people outside your app, so surfaces clean them first:

- Text that looks like a credential is removed from the message.
- An error in the `internal` category, and any plain `Error`, is replaced completely. HTTP, MCP and RPC callers see `Internal server error`. CLI users see `Internal error`.
- `context` is not sent to HTTP, MCP or RPC callers. The CLI does print it when the output is JSON, with credentials removed, unless the error is in the `internal` category.

Write messages for the caller and keep private detail in `cause`. The cleaning is a safety net, not a reason to put secrets in a message.

## Look it up

- [CLI error output](../surfaces/cli.md#error-handling) and the JSON form of a failure
- [HTTP status codes](../surfaces/http.md) and the response body
- [`@ontrails/core` reference](../../packages/core/README.md#error-taxonomy), including `serializeError`, `renderPublicError` and the JSON-RPC renderer
- The decisions behind this design: [ADR-0002](../adr/0002-built-in-result-type.md) for `Result`, [ADR-0026](../adr/0026-error-taxonomy-as-transport-independent-behavior-contract.md) for the error categories and [ADR-0033](../adr/0033-detour-execution-for-recovery.md) for detours
