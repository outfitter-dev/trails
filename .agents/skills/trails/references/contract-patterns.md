# Trail Contract Patterns

Deep reference for trail contract authoring. For the quick overview, see the parent skill.

## Trail ID Naming

IDs are lowercase, dotted, verb-last. The namespace groups related operations; the final segment is the action.

```text
entity.show       # read one
entity.add        # create one
entity.list       # read many
entity.delete     # remove one
entity.archive    # soft-delete
search            # top-level (no namespace needed)
config.validate   # namespace.verb
```

**Rules:**

- Lowercase only. No camelCase, no PascalCase.
- Dots for namespacing. Two segments is typical; three is the max.
- Verb-last: `entity.show` not `show.entity`.
- Use hyphens for multi-word verbs: `math.add-and-double`.
- CLI mapping: dots become subcommands (`myapp entity show`).
- MCP mapping: the app name plus the ID with underscores (`myapp_entity_show`).

## Shared Schemas

Define schemas once, reuse across trails in the same module.

```typescript
// Full entity for detail views
const entitySchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  tags: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});

// Summary for list views — fewer fields, lighter payload
const entitySummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  tags: z.array(z.string()),
});
```

**Patterns:**

- **Entity vs summary:** Full schema for `.show`, summary for `.list`. Lists return arrays of summaries.
- **Enums:** Use `z.enum()` for known value sets. The CLI flag accepts only the listed choices.
- **Array defaults:** Always `.default([])` on optional arrays to avoid null checks.
- **Pagination:** Standardize with `limit`/`offset` fields, both `.optional().default(...)`.

## Example Authoring

Examples serve three roles: agent documentation, test cases, and API specification.

### Structure

```typescript
trail('entity.show', {
  // ...
  examples: [
    {
      name: 'Descriptive test name', // Required — shown in test output
      description: 'Agent-facing context', // Optional — helps agents understand when to use
      input: { name: 'Alpha' }, // Required — must validate against input schema
      expected: { id: '1', name: 'Alpha' }, // Full match — deep equals
    },
    {
      name: 'Schema validation only',
      input: { limit: 20, offset: 0 }, // No expected, no error — validates output schema
    },
    {
      name: 'Partial match',
      input: { name: 'generated-id' },
      expectedMatch: { name: 'generated-id' }, // Subset match — ignores generated fields
    },
    {
      name: 'Error path',
      input: { name: 'nonexistent' },
      error: 'NotFoundError', // Error match — asserts error type name
    },
  ],
});
```

### Guidelines

- **Name every example.** Names appear in test output and MCP tool metadata.
- **Realistic data.** Use `'Alpha'`, `'automation'`, `'pattern'` — not `'test'`, `'foo'`, `'bar'`.
- **Cover at minimum:** one happy path, one key error path.
- **Description is optional** but valuable for agents — explain *when* this scenario applies.
- **Order matters for docs:** put the primary happy path first, error cases last.
- **Keep inputs minimal.** Only include fields that matter for the scenario. Let defaults handle the rest.

## Intent and Flags

`intent` declares the trail's safety posture. `idempotent` is a separate boolean flag.

| Field | Value | When to use |
|-------|-------|-------------|
| `intent` | `'read'` | Pure reads, lookups, searches. No state changes. |
| `intent` | `'destroy'` | Deletes, irreversible mutations. CLI adds `--dry-run` when the trail supports it. |
| `idempotent` | `true` | Safe to retry. Upserts, PUT-style operations. |

Omitting `intent` means "has side effects but not destructive" — typical for create/update. Surface effects: CLI adds `--dry-run` to write and destroy trails that support dry run; MCP sets `readOnlyHint` for `'read'` and `destructiveHint` for `'destroy'`; HTTP maps `'read'` to GET, `'write'` to POST, and `'destroy'` to DELETE.

## Detours

Runtime recovery paths — what to do when a trail fails with a matching `TrailsError`.

```typescript
trail('entity.show', {
  // ...
  detours: [
    {
      on: NotFoundError,
      maxAttempts: 1,
      recover: async ({ input }, ctx) => {
        const search = await ctx.compose('search', { query: input.name });
        if (search.isErr()) return search;
        return Result.ok(search.value);
      },
    },
  ],
});
```

`on` is an error constructor, not a string. `recover` returns a `Result`, and declaration order matters: the first matching detour runs, so put specific error classes before broader ones.

## Field Overrides

Per-field presentation customization. Optional — `.describe()` is usually sufficient.

```typescript
trail('entity.add', {
  // ...
  fields: {
    name: { label: 'Entity Name', hint: 'Case-sensitive match' },
    type: {
      // Labels for the choices; keep z.enum in the schema for validation
      options: [
        { value: 'concept', label: 'Concept' },
        { value: 'tool', label: 'Tool' },
      ],
    },
  },
});
```

## Composition Patterns

Trails that compose others use `composes` and `ctx.compose()`.

**`composes`** — declare which trails this trail composes. Prefer trail objects when the target is statically in scope: `composes: [entityAdd, search]`. Use string IDs only for dynamic or cross-package escape hatches: `composes: ['entity.add', 'search']`.

**`ctx.compose()`** — compose at runtime. Prefer typed trail-object calls (`ctx.compose(entityAdd, input)`) so TypeScript infers input/output. String IDs remain available when the object is not statically in scope. Always `await`, always check `isErr()` before accessing `.value`, never call `.implementation()` directly.

```typescript
const result = await ctx.compose(entityAdd, { name: 'Beta', type: 'tool' });
if (result.isErr()) return result;
```

For independent concurrent composition, use the batch form:

```typescript
const [profile, audit] = await ctx.compose([
  [profileLoad, { id: input.id }],
  [auditRead, { id: input.id }],
]);
```

## Resource Declarations

Trails declare infrastructure dependencies with `resources: [...]`, parallel to `composes` for composition.

```typescript
import { trail, Result } from '@ontrails/core';
import { z } from 'zod';
import { db } from '../resources';

const search = trail('search', {
  resources: [db],
  input: z.object({ query: z.string().describe('Search term') }),
  output: z.array(z.object({ id: z.string(), title: z.string() })),
  implementation: async (input, ctx) => {
    const conn = db.from(ctx);
    return Result.ok(await conn.search(input.query));
  },
});
```

**`db.from(ctx)`** is the primary access pattern. The type is inferred from the resource's `create` factory — no generic annotation needed.

**`ctx.resource?.<Database>('db.main')`** is the escape hatch for dynamic or string-based lookups. `resource` is optional on the context type, so guard the call. Both resolve the same way at runtime.

**When to use each:**

- `db.from(ctx)` — default. Typed, statically analyzable, warden-verifiable.
- `ctx.resource()` — when the resource ID is computed or comes from configuration.

The warden enforces two rules: `resource-declarations` verifies that `db.from(ctx)` and `ctx.resource()` calls match the declared `resources` array; `resource-exists` verifies that declared resource IDs resolve in the topo.

## Type Utilities

`@ontrails/core` exports three type utilities for extracting types from trail definitions without duplicating them:

| Utility | Returns |
|---------|---------|
| `TrailInput<T>` | The validated input type for trail `T` |
| `TrailOutput<T>` | The successful output type for trail `T` |
| `TrailResult<T>` | `Result<TrailOutput<T>, Error>` — the full return type |

```typescript
import type { TrailInput, TrailOutput, TrailResult } from '@ontrails/core';
import { myTrail } from './trails/entity.js';

type Input = TrailInput<typeof myTrail>; // z.infer<typeof myTrail.input>
type Output = TrailOutput<typeof myTrail>; // z.infer<typeof myTrail.output>
type RunResult = TrailResult<typeof myTrail>; // Result<Output, Error>
```

Use `TrailResult<T>` to type function return values that forward a trail's result without repeating the output shape.
