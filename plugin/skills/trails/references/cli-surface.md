# CLI Surface Reference

## Flag Derivation

Zod fields on a trail's `input` schema become CLI flags automatically.

| Zod type | CLI flag behavior |
|----------|------------------|
| `z.string()` | `--flag <value>` (required) |
| `z.string().default('x')` | `--flag [value]` (default: `x`) |
| `z.string().optional()` | `--flag [value]` (optional) |
| `z.boolean()` | `--flag` and `--no-flag` (no value) |
| `z.boolean().default(false)` | `--flag` and `--no-flag` (default: off) |
| `z.number()` | `--flag <value>` (parsed as number) |
| `z.enum(['a', 'b'])` | `--flag <value>` (choices: a, b) |
| `z.array(z.string())` | `--flag <values...>` (variadic) |

**Naming:** camelCase field names become kebab-case flags. `userName` → `--user-name`.

**Help text:** `.describe('...')` on any field becomes the flag's help line. Always add descriptions.

**Positional arguments:** If a trail has exactly one required string field with no default, the CLI auto-promotes it to a positional arg. For multiple positionals or explicit ordering, declare `args: ['src', 'dest']` on the trail spec. Use `args: false` to suppress auto-promotion.

## Output Modes

CLI surfaces support `--output text|json|jsonl` for structured output.

```typescript
surface(graph, {
  presets: [outputModePreset()],
});
```

The surface handles formatting based on mode:

- `text` — Default. Strings print as they are; objects print as indented JSON.
- `json` — Pretty-printed JSON of the Result value.
- `jsonl` — One JSON object per line. Useful for piping to `jq`.

## Exit Code Mapping

Each error category maps to a specific exit code:

<!-- error-taxonomy:start -->
<!-- GENERATED: in the Trails repository, run `bun run error-taxonomy:sync`; check with `bun run error-taxonomy:check`. Variant: exit. -->

| Category | Exit code | Fixed Classes |
| --- | --- | --- |
| `validation` | 1 | `ValidationError`, `AmbiguousError` |
| `not_found` | 2 | `NotFoundError`, `VersionNotSupportedError` |
| `conflict` | 3 | `AlreadyExistsError`, `ConflictError` |
| `permission` | 4 | `PermissionError`, `PermitError` |
| `timeout` | 5 | `TimeoutError` |
| `rate_limit` | 6 | `RateLimitError` |
| `network` | 7 | `NetworkError` |
| `shift` | 10 | `WorkspaceShiftError` |
| `internal` | 8 | `AssertionError`, `InternalError`, `DerivationError`, `RecoverableCompletionError` |
| `auth` | 9 | `AuthError` |
| `cancelled` | 130 | `CancelledError` |

Dynamic classes:

- `RetryExhaustedError` inherits category and surface codes from its wrapped `TrailsError`; retryable is always No.
<!-- error-taxonomy:end -->

Return `Result.err(new NotFoundError(...))` and the CLI exits with code 2. No manual `process.exit()`.

## Subcommand Grouping

Dotted trail IDs become nested subcommands:

| Trail ID | CLI command |
|----------|-------------|
| `greet` | `myapp greet` |
| `entity.show` | `myapp entity show` |
| `entity.list` | `myapp entity list` |
| `math.add` | `myapp math add` |

Groups are created automatically from the dot-separated prefix.

## App-Owned Aliases

Export app-owned CLI bindings as a surfaces overlay so the runtime and compiled contract share the same routes:

```typescript
import { surfaceOverlay } from '@ontrails/core';
import { surface } from '@ontrails/commander';
import { graph } from './app';

export const trailsOverlays = [
  surfaceOverlay({ cli: { 'wf.search': 'wayfind.search' } }),
];

await surface(graph, { overlays: trailsOverlays });
```

`wf search` is a transparent synonym for `wayfind.search`. Compile reads the exported `trailsOverlays` from the app module. For grouped entries and validation rules, see the [CLI surface guide](https://github.com/outfitter-dev/trails/blob/main/docs/surfaces/cli.md).

## Destructive Trails

A trail with `intent: 'destroy'` or `intent: 'write'` gets a `--dry-run` flag when it supports dry run. Trails derives that from the resources the trail declares, so give the resource a `dryRun` instead of branching in the implementation:

```typescript
const projectStore = resource('project.store', {
  create: () => Result.ok(openProjects()),
  dryRun: (live) => {
    const removed = new Set<string>();
    return Result.ok({
      instance: {
        ...live,
        remove: (id: string) => void removed.add(id),
        list: () => live.list().filter((project) => !removed.has(project.id)),
      },
    });
  },
});

const destroy = trail('project.destroy', {
  intent: 'destroy',
  permit: { scopes: ['project:write'] },
  input: z.object({ id: z.string().describe('Project ID') }),
  output: z.object({ remaining: z.number() }),
  resources: [projectStore],
  implementation: (input, ctx) => {
    const store = projectStore.from(ctx);
    store.remove(input.id);
    return Result.ok({ remaining: store.list().length });
  },
});
```

When no resource stands between the trail and its effect, set `dryRun: true` on the trail and change nothing while `ctx.dryRun` is true. Set `dryRun: false` when a dry run makes no sense. A dry run of a trail that does not support it is refused with a `ValidationError`.

## Presets

Presets add common flags and behavior to all commands:

| Preset | What it adds |
|--------|-------------|
| `outputModePreset()` | `--output text\|json\|jsonl` (`-o`), `--json`, `--jsonl`, and `--quiet` (`-q`) flags |
| `cwdPreset()` | `--cwd <dir>` flag |
| `dryRunPreset()` | `--dry-run` flag on every command |

Write and destroy trails that support dry run get `--dry-run` without a preset.

```typescript
surface(graph, {
  presets: [outputModePreset(), cwdPreset()],
});
```

## Surface Options

```typescript
surface(graph, {
  name: 'myapp',           // CLI binary name (defaults to topo name)
  version: '1.0.0',        // --version output
  description: 'My app',   // Top-level help text
  presets: [...],           // Array of preset functions
  resolveInput: async (fields, provided) => {
    // Return provided values plus any missing ones, such as answers to prompts.
    return { ...provided };
  },
});
```

A CLI that always runs as one operator passes that identity in `launchCredentials: { permit }`. A permit returned by `createContext` is discarded.

## Execution Pipeline

The CLI surface delegates to `executeTrail()` from `@ontrails/core` — the same pipeline used by MCP, HTTP, and `run()`. Input is validated by Zod before the implementation receives it. Layers are applied in order. The Result is mapped to an exit code and stdout/stderr by the surface; implementations never call `process.exit()` directly.

## Escape Hatch

For full control over the Commander.js program, use `deriveCliCommands()` to get the command tree, then call `toCommander()`:

```typescript
import { deriveCliCommands } from '@ontrails/cli';
import { toCommander } from '@ontrails/commander';
import { graph } from './app';

const commands = deriveCliCommands(graph);
if (commands.isErr()) throw commands.error;

const program = toCommander(commands.value, {
  name: 'myapp',
  version: '1.0.0',
});

// Add custom Commander.js configuration here
program.parse();
```

This gives you the full Commander.js `Command` instance for manual customization.
