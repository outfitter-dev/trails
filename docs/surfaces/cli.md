---
description: Run your trails as commands, shape their names, flags and output for people and scripts, check the result, and look up every CLI naming, input, output and exit code rule.
---

# CLI Surface

The CLI [surface](../lexicon.md#surface) turns every trail in your [topo](../lexicon.md#topo) into a command. By the end of this page the peaks app will have a short command name, readable output for people and JSON for scripts, and you will know where to look when a command does not do what you expect.

You need the app from [Getting Started](../start/getting-started.md), with the `hello` and `peak.show` trails. The examples name its topo `my-app`. If yours has another name, that name appears in the help text and in the environment variables below.

## Open the app on the CLI

`trails create` already wrote the entry file, `bin/cli.ts`. The part that matters is one call:

```typescript
import { surface } from '@ontrails/commander';

import { app } from '../src/app.js';

await surface(app);
```

Run a trail through it:

```bash
bun bin/cli.ts peak show rainier
```

```json
{
  "elevationM": 4392,
  "name": "Mount Rainier"
}
```

You did not register a command. The trail ID `peak.show` became `peak show`, the schema became the arguments and flags, and the trail's description became the help text.

Two packages do the work. `@ontrails/cli` derives the commands from the topo, and `@ontrails/commander` runs them with [Commander](https://github.com/tj/commander.js).

## Shape it for people and scripts

### Print something readable

Objects print as JSON by default. Register a text renderer to give people a sentence, and `outputModePreset()` to give scripts a `--json` flag. In `bin/cli.ts`, keep the options that are already there and add these:

```typescript
import { outputModePreset, textRenderer } from '@ontrails/cli';
import { surface } from '@ontrails/commander';

import { app } from '../src/app.js';
import { show } from '../src/trails/peak.js';

await surface(app, {
  presets: [outputModePreset()],
  textRenderers: {
    [show.id]: textRenderer(
      show,
      (peak) => `${peak.name}: ${peak.elevationM} m`
    ),
  },
});
```

```bash
bun bin/cli.ts peak show rainier
bun bin/cli.ts peak show rainier --json
```

```text
Mount Rainier: 4392 m
{
  "elevationM": 4392,
  "name": "Mount Rainier"
}
```

`textRenderer()` types `peak` from the trail's output schema, so the renderer stops compiling if the output changes under it. [Output](#output) has the full rules.

### Give a command a shorter name

Add a `cli` binding to the `surfaces` [overlay](../lexicon.md#overlay) in `src/app.ts`. The generated file already exports `trailsOverlays` with a `scaffold` entry. Put the new entry first and leave that one alone. If `trailsOverlays` already has a `surfaceOverlay()`, add the `cli` key to that call, because a second one fails with `Duplicate "surfaces" overlay namespace`:

```typescript
import { surfaceOverlay, topo } from '@ontrails/core';

export const trailsOverlays = [
  surfaceOverlay({ cli: { lookup: 'peak.show' } }),
  // ...the generated scaffold entry
];
```

```bash
bun bin/cli.ts lookup whitney
```

```text
Mount Whitney: 4421 m
```

`peak show whitney` still works. Both names run the same trail. The generated `bin/cli.ts` passes `trailsOverlays` to `surface()` as `overlays`; if you wrote your own entry file, pass it yourself. [Command routes and aliases](#command-routes-and-aliases) covers command groups and aliases that belong to one trail.

### Choose which trails appear

```typescript
await surface(app, { exclude: ['hello'] });
```

`include` narrows the surface to matching trail IDs, and `exclude` is applied first. `*` matches one dotted segment and `**` matches any depth. A trail with `visibility: 'internal'` stays hidden unless `include` names its exact ID.

### Say who the command runs as

A trail that declares a [permit](../lexicon.md#permit) refuses anonymous callers. If the CLI always runs as a local operator, set that identity when you open it:

```typescript
await surface(app, {
  launchCredentials: {
    permit: { actors: [], id: 'local-operator', scopes: ['peak:write'] },
  },
});
```

[Identity](#identity) covers permit and token flags.

## Check it

`--help` shows exactly what was derived:

```bash
bun bin/cli.ts peak show --help
```

```text
Usage: my-app peak show [options] [id]

Look up a peak by its short name

Arguments:
  id                    Short name of the peak, such as "rainier"

Options:
  --id <value>          Short name of the peak, such as "rainier" (required
                        unless given as [id])
  --input <value>       Path to a JSON file (or `-` for stdin) to merge before
                        explicit positional args and flags
  --input-json <value>  JSON object to merge before explicit positional args and
                        flags
  (flags from your presets follow)
```

Then compile, and read the routes back from the lock file:

```bash
bunx trails compile --permit '{"actors":[],"id":"local-dev","scopes":["project:write","topo:write"]}'
bunx trails wayfind peak.show --contract
```

The output is long. The `cli` section lists the canonical route and your alias:

```json
{
  "path": ["peak", "show"],
  "routes": [
    { "kind": "canonical", "path": ["peak", "show"], "source": "derived", "target": "peak.show" },
    { "kind": "alias", "path": ["lookup"], "source": "surface", "target": "peak.show" }
  ]
}
```

An agent reading the committed `trails.lock` now sees the same commands as a person running the CLI.

## When a command fails

**`error: unknown option '--json'`.** The flag comes from a preset that this CLI does not register. Add `outputModePreset()` to `presets`, as above. The same applies to `--token` (`tokenPreset()`) and `--permit` (`permitPreset()`). `--dry-run` is different: it appears only on trails that [support it](#dry-run).

**`Error: No permit provided`, exit code 4.** The trail needs scopes and the caller is anonymous. The message lists them:

```text
Error: No permit provided
  Required scopes: peak:write
  Grant with: --permit '{"actors":[],"id":"<caller-id>","scopes":["peak:write"]}'
```

Pass that flag if the CLI registers `permitPreset()`, or set `launchCredentials`.

**`Error: id: Invalid input: expected string, received undefined`, exit code 1.** A required value is missing. Run the command with `--help` and look for "required" in the descriptions.

**`The "surfaces" overlay cli binding "x" resolves to no trails`.** A name in `surfaceOverlay()` points at a trail ID that is not in the topo. The message names the binding. Fix the ID, then run the command again. A scalar binding that matches several trails fails the same way and asks for a list.

For other symptoms, see [Troubleshooting](../guides/troubleshooting.md).

## Commands and routes

### How trail IDs map to commands

Each dot in a trail ID starts another command segment:

| Trail ID | Command |
| --- | --- |
| `hello` | `my-app hello` |
| `peak.show` | `my-app peak show` |
| `peak.note.add` | `my-app peak note add` |

A command can also be a parent, so `peak` and `peak.show` can both be trails. When a parent takes a positional argument, a token that names a child command goes to the child, and any other token goes to the parent.

The command model is checked before Commander sees it. Two trails or aliases that claim one path are refused with `Duplicate CLI path: peak show`.

### Command routes and aliases

Keep the derived command for most trails. Add a route when the CLI needs a compatibility name, a shorter command, or wording that suits an operator. A route cannot change input, output, intent, permits, resources or behavior.

An alias is an alternate approach to the same command, one of the [surface accommodations](../concepts/surface-accommodations.md) that [ADR-0050](../adr/0050-surface-accommodations-preserve-trail-identity.md) defines. If the alternate form needs different input, it must still normalize into the trail's own input contract. If it changes permits, errors, output, lifecycle or side effects, or hides which trail is running, write another trail.

An alias that belongs to one trail goes on the trail:

```typescript
export const show = trail('peak.show', {
  cli: {
    aliases: ['find', ['lookup', 'peak']],
  },
  // ...
});
```

- A string is a sibling of the last segment. `find` accepts `my-app peak find`.
- An array is a complete path. `['lookup', 'peak']` accepts `my-app lookup peak`.
- `cli: 'find'` makes the canonical command `my-app find`, and `cli: { path: ['peak', 'find'] }` makes it `my-app peak find`. Either one replaces `my-app peak show`. Prefer an alias unless the canonical name is what should change.

An alias that belongs to the app goes in `surfaceOverlay({ cli })`:

```typescript
export const trailsOverlays = [
  surfaceOverlay({
    cli: {
      // A string is a synonym for one trail. Dots split the name, so this
      // accepts `my-app field lookup`.
      'field.lookup': 'peak.show',
      // A list is a command group: `my-app guide peak show`, `my-app guide hello`.
      guide: ['peak.show', 'hello'],
    },
  }),
];
```

- A string must resolve, by exact ID or dotted glob, to exactly one trail.
- A list adds a prefixed command for each member and keeps the member's identity. A list of one is still a group.
- A list that matches nothing is refused.

`trails compile` reads the same export, records the bindings under `overlays.surfaces` in `trails.lock`, and adds each route to its trail's entry. Compile, validate, survey, Wayfinder and schema inspection therefore agree with the running CLI.

## Input

### Flag derivation

Flags come from the trail's input schema, for every field that a flag can represent truthfully.

| Zod type | Flag | How to pass it |
| --- | --- | --- |
| `z.string()` | `--name <value>` | `--name rainier` |
| `z.number()` | `--count <value>` | `--count 3` |
| `z.boolean()` | `--verbose` | A switch, with a `--no-verbose` form |
| `z.enum(['a', 'b'])` | `--format <value>` | One of the listed choices |
| `z.enum(Level)`, a numeric enum | `--level <value>` | One of the numbers |
| `z.array(z.enum(['a', 'b']))` | `--mode [value]` | `--mode a b` or `--mode a --mode b` |
| `z.array(z.string())`, `z.array(z.number())` | `--tag <values...>` | `--tag a b` or `--tag a --tag b` |
| `z.string().optional()` | `--name [value]` | Leave it out |
| `z.string().default('x')` | `--name [value]` | Leave it out to get `x` |

`camelCase` fields become `--kebab-case` flags, so `minElevationM` becomes `--min-elevation-m`. `.describe('text')` becomes the help text. A name that starts with `no` is an ordinary flag: `noCache` becomes `--no-cache`, which sets `noCache` to `true`. A name that cannot be written as a flag, such as one with a space, is a `ValidationError` that names the trail and the field when the CLI is built.

Nested objects, arrays of objects and `z.date()` fields get no flag. Pass them through [structured input](#structured-input).

For a list of choices, declare the array directly. With `ranges: z.array(z.enum(['cascades', 'sierra'])).default([])`, leaving out `--ranges` gives the empty default, `--ranges cascades` gives one value, and `--ranges cascades sierra` or `--ranges cascades --ranges sierra` gives both. The values you pass replace the default instead of adding to it. A union of one value and an array is not needed. The same declaration accepts [repeated HTTP query keys](http.md#input-handling).

The first token after such a flag is always taken as its value. After that, collection stops at a child command name or at a value outside the choices. `normalizeCliArgv()` in `@ontrails/cli` owns this grammar, and an adapter applies it before parsing. If a nested command repeats a list-of-choices flag that it inherits, both must have the same shape and choices, or the command model is refused.

Versioned trails also get `--trail-version <version>`. It accepts a live version number or an unambiguous marker prefix, and it is removed before the trail's input is validated. The flags themselves come from the current version, but their choices follow the version you select. If version 1 takes `level: z.enum(['low', 'high'])` and version 2 takes other values, `--trail-version 1 --level low` works, and a value that version 1 does not list is refused with the ones it does. Help and completions list the current choices. A field that only an older version has gets no flag; pass it through [structured input](#structured-input).

### Positional args

If a trail has exactly one required string field with no default, that field is also a positional argument. `my-app peak show rainier` and `my-app peak show --id rainier` are the same call.

To take several, list them in `args`:

```typescript
export const compare = trail('peak.compare', {
  args: ['first', 'second'],
  implementation: (input) =>
    Result.ok({ compared: [input.first, input.second] }),
  input: z.object({
    first: z.string(),
    metric: z.boolean().default(true),
    second: z.string(),
  }),
  intent: 'read',
  output: z.object({ compared: z.array(z.string()) }),
});
```

```bash
my-app peak compare rainier whitney
```

`args` accepts string and enum fields, in the order you want them. Each one keeps its flag. Fields you do not list are flags only. Set `args: false` to turn off the automatic positional.

### Structured input

Every trail with a non-empty object input also takes the whole input as JSON:

- `--input-json '<json>'` passes it inline.
- `--input <path>` reads a file, and `--input -` reads stdin.

```bash
echo '{"id":"rainier"}' | my-app peak show --input -
```

The CLI merges input in this order, and later sources win:

1. The structured JSON
2. Positional arguments
3. Flags
4. Prompts for missing values, when the host sets a `resolveInput` such as [`resolveInputWithClack`](../../packages/cli/README.md#interactive-input)

The merged object is validated once, against the trail's schema. When a schema has a field that no flag can express, `--help` still shows both options.

### Date shortcuts

A field with a date type (`z.iso.date()`, `z.iso.datetime()` or `z.date()`) accepts these shortcuts, whatever the field is called. A plain `z.string()` field does not.

| Shortcut | Becomes |
| --- | --- |
| `today` | The start of today |
| `yesterday` | The start of yesterday |
| `7d`, `30d`, any `<N>d` | The start of the day that many days ago |
| `this-week` | The start of this week's Monday |
| `this-month` | The start of the first day of this month |

Each one is a single moment in UTC, not a range. A date field receives `2026-12-19`, and a datetime field receives `2026-12-19T00:00:00.000Z`. `z.date()` has no flag, so pass its shortcut through structured input.

### All pages of a list

A trail gets an `--all` flag when its input has a `cursor` field and its output has `items`, `hasMore` and `nextCursor`, the pagination pattern from `@ontrails/core/patterns`. `--all` runs the trail once for each page and returns one result holding every item. With `--jsonl` it prints each item as it arrives.

## Flag presets

A preset adds a reusable set of flags. Apart from `--dry-run`, none is present until you register it in `presets`.

| Preset | Flags |
| --- | --- |
| `outputModePreset()` | `--output <mode>` or `-o` (`text`, `json`, `jsonl`), `--json`, `--jsonl`, `--quiet` or `-q` |
| `cwdPreset()` | `--cwd <path>`, which sets `ctx.cwd` for that command |
| `dryRunPreset()` | `--dry-run` |
| `permitPreset()`, `devPermitPreset()`, `tokenPreset()` | `--permit`, `--dev-permit`, `--token` |

All of them come from `@ontrails/cli`. The [Commander adapter](../../adapters/commander/README.md#trace-watch-token-and-progress) covers `--trace`, `--watch` and progress output.

### Dry run

`--dry-run` appears by itself on every trail that writes or destroys and [supports dry run](../guides/resources.md#dry-run). Trails works that out from the resources the trail declares. A trail that does not support it has no flag, and Commander answers `error: unknown option '--dry-run'`. In text mode, a successful dry run writes `Dry run: nothing was changed.` to stderr.

## Identity

A command runs as whoever its credential says:

- `--token` is verified through the app's `auth` resource.
- `--permit` is taken as stated, and only when the host's policy allows it.
- With neither, the caller is whoever `launchCredentials` names.
- With none of the three, the caller is anonymous and reaches public trails only.

[Permits](../guides/permits.md#supply-a-permit-on-the-cli) shows each step, and [Sign-in](../guides/sign-in.md) adds `login` to a CLI.

`launchCredentials` takes `{ permit }`, or `{ token }` to verify a token the host read itself. A permit flag replaces the launch credential, and a refused flag fails the command instead of falling back to it. `createContext` seeds the logger, environment and extensions; a permit it returns is discarded. See [Permit identity migration](../migration/permit-identity.md#cli-hosts-pass-identity-as-a-launch-credential).

## Output

### Output mode

The first match decides the format:

1. `--json`
2. `--jsonl`
3. `--output <mode>`
4. `<TOPO>_JSON=1` in the environment
5. `<TOPO>_JSONL=1` in the environment
6. `text`

`<TOPO>` is the topo name in uppercase with every other character replaced by `_`, so `my-app` reads `MY_APP_JSON`. A name that starts with a digit gets a leading `_`: `1app` reads `_1APP_JSON`. The environment variables work without `outputModePreset()`.

`ctx.logger` writes to stderr, so its lines stay out of this output. A `console.log` does not, and neither does a sink from `createConsoleSink()` unless you [send it to stderr](mcp.md#when-a-tool-fails).

In `text` mode strings print as they are and objects print as indented JSON. In `jsonl` mode an array prints one item on each line.

### Per-trail text renderers

`textRenderers` maps a trail ID to a function that receives the output. Return a string to print it, or return nothing if the function wrote its own output. `textRenderer(trail, fn)` infers the parameter type from the trail; a plain function works too.

A renderer runs only in `text` mode. These cases print the default form instead:

- JSON or JSONL output, including `--all --jsonl`, prints the trail's raw output.
- A trail with no renderer prints as described above.
- An `--all` result that no longer fits the trail's output schema, such as `paginatedOutput()` without its `total`, skips the renderer.
- A run with `--trail-version` skips it, unless you register one under `<trailId>@<version>`.

`surface()`, `createProgram()`, `deriveCliCommands()`, `createOnResult()` and `defaultOnResult()` all accept `textRenderers`.

### Your own result handling

`onResult` replaces the default printing. Throw the error to keep the exit code mapping:

```typescript
import { deriveOutputMode, output } from '@ontrails/cli';
import { surface } from '@ontrails/commander';

import { app } from '../src/app.js';

await surface(app, {
  onResult: async (ctx) => {
    if (ctx.result.isErr()) {
      console.error(`Failed: ${ctx.trail.id}`);
      throw ctx.result.error;
    }
    const { mode } = deriveOutputMode(ctx.flags, ctx.topoName);
    await output(ctx.result.value, mode);
  },
});
```

`ctx.topoName` carries the topo name for the environment variables. `output(value, mode)` writes one value to stdout in the given mode.

## Error handling

A trail that returns `Result.err()` sets the exit code from its error's category. [Results and errors](../concepts/results-and-errors.md) explains which error to return.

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

An error that is not a `TrailsError` exits with 8, and its message is replaced by `Internal error`.

In text mode the message goes to stderr:

```text
Error: No peak named "olympus"
```

When the caller asked for JSON or JSONL, by flag or environment variable, the failure is JSON on stderr too:

```json
{
  "error": {
    "category": "not_found",
    "message": "No peak named \"olympus\"",
    "name": "NotFoundError",
    "retryable": false,
    "code": 2,
    "surface": "cli"
  },
  "ok": false
}
```

Some errors add a `context` object with details such as the operation and resource. Stdout stays reserved for successful output, so a script can read stderr after a non-zero exit. The exception is `--trace` with JSON output, which writes one `{ ok, error, tracing }` document to stdout.

## Use another CLI library

`@ontrails/cli` does not depend on Commander. `deriveCliCommands()` returns the commands as data, each with a path, arguments, flags and an `execute()` function, and an adapter turns them into a program. This is what `surface()` does for you:

```typescript
import { defaultOnResult, deriveCliCommands } from '@ontrails/cli';
import { toCommander } from '@ontrails/commander';

import { app } from '../src/app.js';

const commands = deriveCliCommands(app, { onResult: defaultOnResult });
if (commands.isErr()) throw commands.error;

const program = toCommander(commands.value, { name: 'my-app' });
await program.parseAsync();
```

Pass `onResult`. Without it, `deriveCliCommands()` prints nothing and a failed trail exits with 0. To use yargs, oclif or anything else, read the same `CliCommand[]` and write your own adapter.

## Describe commands as data

Set `schema: true` on `surface()` to add a `schema` command that describes the app's own commands as JSON:

```bash
my-app schema peak show
```

With no path it returns an index. With a canonical or alias path it returns the command path, trail ID, arguments, flags, routes, aliases, input and output schemas, examples and version details. A path that is also a namespace adds a `namespace.commands` array with each child's contract. The Trails CLI uses the same feature: try `bunx trails schema wayfind`.

The output covers the commands this surface exposes. An app can widen it for development or agent use, but it must not reveal internal schemas that the author did not choose to expose.

## Where to go next

- [Commander adapter](../../adapters/commander/README.md): custom commands, grouped help, shell completions, and a [default action](../../adapters/commander/README.md#bare-interactive-invocation) for a bare invocation.
- [CLI command model](../../packages/cli/README.md): interactive prompts and app sign-in.
- [MCP Surface](mcp.md) and [HTTP Surface](http.md): open the same trails to agents and web clients.

Where this comes from: `packages/cli/src/` (`build.ts`, `flags.ts`, `output.ts`, `date-shortcuts.ts`, `argv.ts`), `adapters/commander/src/`, and the tests beside them. The exit code table is generated from `packages/core/src/errors.ts`.
