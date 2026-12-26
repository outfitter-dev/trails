Common before/after patterns when converting imperative code to Trails.

## Throwing errors to Result.err

```typescript
// Before
const user = await db.findUser(id);
if (!user) throw new Error('User not found');

// After
import { Result, NotFoundError } from '@ontrails/core';

const user = await db.findUser(input.id);
if (!user) return Result.err(new NotFoundError('User not found'));
return Result.ok(user);
```

## console.log to structured output

### Before structured output

```typescript
const result = await computeReport(params);
console.log(JSON.stringify(result, null, 2));
```

### After structured output

```typescript
// The implementation returns data. The surface decides how to render it.
const result = await computeReport(input);
return Result.ok(result);
// CLI prints JSON, MCP returns content[], HTTP sends application/json
```

## process.exit to error taxonomy

### Before error taxonomy

```typescript
if (!valid) {
  console.error('Invalid input');
  process.exit(1);
}
```

### After error taxonomy

```typescript
import { ValidationError } from '@ontrails/core';

// ValidationError maps to exit code 1, HTTP 400, JSON-RPC -32602 automatically
if (!valid) return Result.err(new ValidationError('Invalid input'));
```

## try/catch wrapping to Result

```typescript
// Before
try {
  const resp = await fetch(url);
  return await resp.json();
} catch (e) {
  throw new Error('Fetch failed');
}

// After
import { Result } from '@ontrails/core';

// fromFetch maps failures to the matching TrailsError, so return them as they are
const resp = await Result.fromFetch(url);
if (resp.isErr()) return resp;
return Result.ok(await resp.value.json());
```

## Boolean flags to intent enum

### Before intent enum

```typescript
// What does this even mean together?
const flags = { readOnly: true, destructive: false, safe: true };
```

### After intent enum

```typescript
// One field, three values, no ambiguity
const show = { intent: 'read' }; // GET, readOnlyHint: true
const update = { intent: 'write' }; // POST, default
const remove = { intent: 'destroy' }; // DELETE, destructiveHint: true
```
