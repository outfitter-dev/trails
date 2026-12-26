# Trail Template

Annotated skeleton. Copy, rename, fill in.

```typescript
import { trail, NotFoundError, Result } from '@ontrails/core';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Shared schemas (optional — define here if reused across trails in this file)
// ---------------------------------------------------------------------------

const outputSchema = z.object({
  // Define the shape of successful results.
  // This schema is required for MCP and HTTP surfaces.
  id: z.string(),
  name: z.string(),
});

// ---------------------------------------------------------------------------
// namespace.verb
// ---------------------------------------------------------------------------

export const myTrail = trail('namespace.verb', {
  // One sentence: what this trail does.
  description: 'What this trail does in one sentence',

  // --- Input schema ---
  // Every field gets .describe() — it becomes --help text and MCP descriptions.
  // Required fields: plain z.string(), z.number(), etc.
  // Optional fields: .optional() — becomes an optional flag/parameter.
  // Defaults: .default(value) — used when the field is omitted.
  input: z.object({
    name: z.string().describe('Human-readable field description'),
    type: z.string().optional().describe('Optional filter or category'),
    verbose: z.boolean().default(false).describe('Show detailed output'),
  }),

  // --- Output schema ---
  // Required for MCP/HTTP. Must match what the implementation returns via Result.ok().
  output: outputSchema,

  // --- Intent and flags ---
  // intent: 'read',       // No side effects — safe for agents to call freely
  // intent: 'destroy',    // Irreversible — needs a permit; CLI adds --dry-run when resources support it
  // idempotent: true,     // Safe to retry — sets the MCP idempotentHint
  // permit: { scopes: ['namespace:write'] }, // Scopes a caller needs; Warden warns when a write trail has none
  // Omit intent for standard create/update operations.

  // --- Detours (optional) ---
  // Runtime recovery paths — what to do when this trail fails.
  // detours: [
  //   {
  //     on: NotFoundError,
  //     maxAttempts: 1,
  //     recover: async ({ input }, ctx) => {
  //       const fallback = await ctx.compose('search', { query: input.name });
  //       if (fallback.isErr()) return fallback;
  //       return Result.ok(fallback.value);
  //     },
  //   },
  // ],

  // --- Examples ---
  // Each example is both agent documentation AND a test case.
  // testAll() runs these automatically.
  examples: [
    {
      // Full match: deep-equals the expected output
      name: 'Descriptive name for the happy path',
      description: 'Agent-facing context about when this scenario applies',
      input: { name: 'Example' },
      expected: { id: '1', name: 'Example' },
    },
    {
      // Schema-only: no expected, no error — validates against output schema
      name: 'Schema validation scenario',
      input: { name: 'Another', verbose: true },
    },
    {
      // Partial match: asserts the output contains this subset
      name: 'Partial match for generated output',
      input: { name: 'Generated' },
      expectedMatch: { name: 'Generated' },
    },
    {
      // Error match: asserts the error type by name
      name: 'Error case description',
      input: { name: 'nonexistent' },
      error: 'NotFoundError',
    },
  ],

  // --- Resources (optional) ---
  // Declare external dependencies so the framework manages lifecycle and testing.
  // resources: [db],

  // --- Implementation ---
  // Establishes how the trail runs from validated input to Result output.
  // Receives validated input and TrailContext.
  // Return Result — never throw.
  // Keep surface-agnostic: no process.exit(), no console.log().
  implementation: async (input, ctx) => {
    // Establish the path through this trail. Input types are guaranteed by the schema.
    // Use ctx for resources, logging, tracing, signals, and composing other trails.

    // Access a declared resource — typed from the resource's create() return:
    // const conn = db.from(ctx);
    // const record = await conn.findByName(input.name);

    // Error (use the most specific TrailsError subclass). Replace this check with your own:
    if (input.name === 'nonexistent') {
      return Result.err(new NotFoundError(`Thing "${input.name}" not found`));
    }

    // Success:
    return Result.ok({ id: '1', name: input.name });
  },
});
```
