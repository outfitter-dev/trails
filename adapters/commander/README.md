# @ontrails/commander

Commander adapter for Trails. Use this package when you want to expose a topo as a Commander-powered command-line program while keeping `@ontrails/cli` focused on framework-agnostic command derivation.

## Usage

```typescript
import { surface } from '@ontrails/commander';
import { graph } from './app';

await surface(graph);
```

For program construction without parsing argv:

```typescript
import { createProgram } from '@ontrails/commander';
import { graph } from './app';

const program = createProgram(graph, { name: 'myapp' });
```

For lower-level adapter wiring, derive the command model with `@ontrails/cli` and materialize it with `toCommander()`:

```typescript
import { deriveCliCommands } from '@ontrails/cli';
import { toCommander } from '@ontrails/commander';
import { graph } from './app';

const commands = deriveCliCommands(graph);
if (commands.isErr()) {
  throw commands.error;
}

const program = toCommander(commands.value, { name: 'myapp' });
```

## Multiselect flags

Schema fields such as `z.array(z.enum(['cli', 'mcp', 'http']))` derive a bounded multiselect flag. The shared CLI argv normalizer lets adapters accept both contiguous and repeated forms; Commander applies it automatically:

```bash
myapp create --surfaces cli mcp http
myapp create --surfaces cli --surfaces mcp --surfaces http
```

The first matching token after the flag is its explicit value. After that first value, additional collection stops before known child routes or values outside the declared choices. Adopters do not need custom parsing or surface configuration for either form.

## Installation

These installation examples target Trails `0.4.1` on the normal npm release line.

```bash
bun add --exact @ontrails/cli@0.4.1 @ontrails/commander@0.4.1
```

## Migration

<!-- warden-ignore-next-line -->
This package replaces the old `@ontrails/cli/commander` subpath.

<!-- warden-ignore-next-line -->
- Before: `import { surface } from '@ontrails/cli/commander'`
- After: `import { surface } from '@ontrails/commander'`

## App sign-in

Apps declaring `authLogin` from `@ontrails/permits` receive `auth login` and `auth login --device` through the ordinary `surface` or `createProgram` entrypoint. See the [CLI app setup](../../packages/cli/README.md#app-sign-in) for the declaration, client registration and normal user commands.

The optional `login` host configuration is forwarded to `@ontrails/cli`. Browser opening, device instructions and credential writes happen only when the explicit login command runs. Tests can provide a memory credential store and local browser/device callbacks through that option.

## Custom commands and grouped root help

Mix imperative or interactive Commander commands alongside derived trail commands using `commands`, `configureProgram` (for root setup before command registration such as `program.enablePositionalOptions()`), or `extendProgram` (for post-registration customization), and organize root `--help` into named sections with `helpGroups`:

```typescript
import { createProgram } from '@ontrails/commander';
import { graph } from './app';

const program = createProgram(graph, {
  commands: [
    {
      name: 'tui',
      aliases: ['ui'],
      description: 'Launch interactive terminal UI',
      action: () => {
        // start TUI
      },
    },
  ],
  extendProgram: (prog) => {
    prog
      .command('doctor')
      .description('Check local environment')
      .action(() => {});
  },
  helpGroups: [
    { heading: 'Interactive:', commands: ['tui'] },
    { heading: 'Auth:', commands: ['auth.*'] },
    { heading: 'Diagnostics:', commands: ['doctor'] },
  ],
});
```

Registered custom commands and their aliases bypass trail multiselect argv normalization so their arguments pass through untouched. Root `--help` renders configured sections in explicit group order with alphabetical commands inside each section, while leaving purely trail-derived CLIs unchanged when no custom commands or groups are configured.

## Per-trail text renderers

Pass `textRenderers` on `createProgram()` or `surface()` to format human-readable `text` output per `trail.id` while keeping `--json`, `--jsonl`, and paginated `--all --jsonl` streaming as raw schema output:

```typescript
import { outputModePreset } from '@ontrails/cli';
import { createProgram } from '@ontrails/commander';
import { graph } from './app';

const program = createProgram(graph, {
  presets: [outputModePreset()],
  textRenderers: {
    doctor: (report: { ok: boolean; summary: string }) =>
      `${report.ok ? 'OK' : 'FAIL'}: ${report.summary}`,
  },
});
```

Trails without an entry in `textRenderers` retain default `output()` formatting (`JSON.stringify` for objects, direct strings for string outputs). When a custom `onResult` delegates to `defaultOnResult(ctx)`, `ctx.textRenderers` is forwarded automatically.
