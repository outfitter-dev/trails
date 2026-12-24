# Error Taxonomy Reference

## Error Classes

Each class belongs to one category, and the category sets the codes on every surface.

<!-- error-taxonomy:start -->
<!-- GENERATED: in the Trails repository, run `bun run error-taxonomy:sync`; check with `bun run error-taxonomy:check`. Variant: class. -->

| Error class | Category | HTTP | CLI Exit | JSON-RPC | Retryable |
| --- | --- | --- | --- | --- | --- |
| `ValidationError` | `validation` | 400 | 1 | -32602 | No |
| `AmbiguousError` | `validation` | 400 | 1 | -32602 | No |
| `AssertionError` | `internal` | 500 | 8 | -32603 | No |
| `NotFoundError` | `not_found` | 404 | 2 | -32001 | No |
| `VersionNotSupportedError` | `not_found` | 404 | 2 | -32001 | No |
| `AlreadyExistsError` | `conflict` | 409 | 3 | -32603 | No |
| `ConflictError` | `conflict` | 409 | 3 | -32603 | No |
| `PermissionError` | `permission` | 403 | 4 | -32600 | No |
| `PermitError` | `permission` | 403 | 4 | -32600 | No |
| `TimeoutError` | `timeout` | 504 | 5 | -32603 | Yes |
| `RateLimitError` | `rate_limit` | 429 | 6 | -32603 | Yes |
| `NetworkError` | `network` | 502 | 7 | -32603 | Yes |
| `WorkspaceShiftError` | `shift` | 503 | 10 | -32603 | Yes |
| `InternalError` | `internal` | 500 | 8 | -32603 | No |
| `DerivationError` | `internal` | 500 | 8 | -32603 | No |
| `RecoverableCompletionError` | `internal` | 500 | 8 | -32603 | No |
| `AuthError` | `auth` | 401 | 9 | -32600 | No |
| `CancelledError` | `cancelled` | 499 | 130 | -32603 | No |

Dynamic classes:

- `RetryExhaustedError` inherits category and surface codes from its wrapped `TrailsError`; retryable is always No.
<!-- error-taxonomy:end -->

The sections below say when to use each class and how to construct it.

### validation

- **ValidationError** — Input fails schema or business rules. `new ValidationError('age must be positive', { context: { field: 'age', value: -1 } })`
- **AmbiguousError** — Input matches multiple interpretations. `new AmbiguousError('name matches 3 users', { context: { candidates: ['alice', 'alex', 'ali'] } })`

### not_found

- **NotFoundError** — Entity or resource not found. `new NotFoundError("User 'alice' not found", { context: { entity: 'User', id: 'alice' } })`
- **VersionNotSupportedError** — Requested trail version is not available. `new VersionNotSupportedError('entity.show', 3, [1, 2], 'v3 was removed')`

### conflict

- **AlreadyExistsError** — Entity with that ID already exists. `new AlreadyExistsError("User 'alice' already exists", { context: { entity: 'User', id: 'alice' } })`
- **ConflictError** — State conflict (concurrent modification, version mismatch). `new ConflictError('version mismatch', { context: { expected: 3, actual: 5 } })`

### permission

- **PermissionError** — Authenticated but not authorized. `new PermissionError('cannot delete admin users')`
- **PermitError** — Permit extraction or enforcement failed before execution entered the implementation. `new PermitError('Missing required scope', { context: { scope: 'entity:write' } })`

### timeout

- **TimeoutError** — Operation exceeded time limit. `new TimeoutError('API call timed out after 30s', { context: { timeoutMs: 30000 } })`

### rate_limit

- **RateLimitError** — Too many requests. `new RateLimitError('rate limit exceeded', { retryAfter: 5 })` (seconds)

### network

- **NetworkError** — Upstream service unreachable. `new NetworkError('DNS resolution failed for api.example.com')`

### internal

- **InternalError** — Unexpected failure. Catch-all for bugs. `new InternalError('unexpected null in pipeline')`
- **DerivationError** — Framework or rendering derivation failure. `new DerivationError('could not derive CLI fields from schema')`
- **RecoverableCompletionError** — Internal completion failure where recovery may still run before the final result is reported. `new RecoverableCompletionError('trace sink flush failed')`
- **AssertionError** — Invariant violation. `new AssertionError('items array must not be empty after filter')`

### auth

- **AuthError** — Not authenticated. Missing or invalid credentials. `new AuthError('API key expired')`

### shift

- **WorkspaceShiftError** — The observed workspace changed during one run, so its verdict is void. `new WorkspaceShiftError('workspace changed during check')`

### cancelled

- **CancelledError** — Operation cancelled by user or caller. `new CancelledError('user aborted')`

### wrapped category

- **RetryExhaustedError** — Detour recovery exhausted. Inherits the wrapped `TrailsError` category for surface mappings and sets `retryable` to `false`. `new RetryExhaustedError(error, { attempts: 3, detour: 'NotFoundError' })`

## Pattern Matching

### By instance

```typescript
import { NotFoundError, ValidationError } from '@ontrails/core';

if (error instanceof NotFoundError) {
  // handle missing entity
} else if (error instanceof ValidationError) {
  // handle bad input
}
```

### By category

```typescript
switch (error.category) {
  case 'not_found': // ...
  case 'validation': // ...
  case 'network': // retry
}
```

### Type guard

```typescript
import { isTrailsError } from '@ontrails/core';

if (isTrailsError(value)) {
  console.log(value.category, value.message);
}
```

### Retryable check

```typescript
import { isRetryable } from '@ontrails/core';

if (isRetryable(error)) {
  // safe to retry — timeout, rate_limit, network, or shift
}
```

## Serialization

Errors serialize cleanly for logging, surface rendering, and persistence:

```typescript
import { serializeError, deserializeError } from '@ontrails/core';

const json = serializeError(error);
// { name: 'NotFoundError', category: 'not_found', message: '...', retryable: false, context: {...}, stack: '...' }

const restored = deserializeError(json);
// Full TrailsError instance with correct prototype chain
```

## Error Composition in Composite Trails

Propagate upstream errors directly. Wrap only when adding context:

```typescript
// Propagate as-is (most common)
const result = await ctx.compose(lookupUser, { id });
if (result.isErr()) return result;

// Wrap when adding context (rare — only when upstream error would be misleading)
if (result.isErr()) {
  return Result.err(
    new InternalError(`Failed to load profile: ${result.error.message}`, {
      cause: result.error,
    })
  );
}
```
