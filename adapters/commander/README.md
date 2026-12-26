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

## Schema and shell completions

Enable either built-in on `surface()`, `createProgram()` or `toCommander()`. Both use the commands already derived for your program.

```typescript
import { surface } from '@ontrails/commander';
import { graph } from './app';

await surface(graph, { name: 'myapp', schema: true, completions: true });
```

```bash
myapp schema
myapp schema work list
myapp completions zsh
myapp completions install --shell fish
```

`schema [command...]` writes JSON for the full CLI, a namespace or a single trail. Command aliases work too. `completions` prints a Bash, Zsh or Fish script. Only `completions install` writes a file, using `$SHELL` when you omit `--shell`. Choose the executable name that will be on the user's PATH. If you omit `name`, Commander infers it when parsing the executable path.

For Bash, installation uses the first absolute directory in `BASH_COMPLETION_USER_DIR`, then `$XDG_DATA_HOME/bash-completion` or `~/.local/share/bash-completion`. Fish uses `$XDG_CONFIG_HOME/fish/completions` or `~/.config/fish/completions`. Zsh uses `~/.local/share/zsh/site-functions`. Directory links may point within the selected base directory. The installer refuses a linked destination file and any path that escapes the base.

The names `schema` and `completions` are reserved when enabled. An app that already provides both `completions` and `completions.__complete` as canonical trails can keep its own suggestions and add the shared installer.

## Trace, watch, token and progress

Register the presets your app supports. For example, a local tasks CLI can watch its source directory and repeat the same parsed command after a save.

```typescript
import { watch } from 'node:fs/promises';
import {
  outputModePreset,
  tokenPreset,
  tracePreset,
  watchPreset,
} from '@ontrails/cli';
import { createProgram } from '@ontrails/commander';
import { graph } from './app';

const program = createProgram(graph, {
  presets: [outputModePreset(), tokenPreset(), tracePreset(), watchPreset()],
  watch: async ({ execute }) => {
    await execute();
    for await (const change of watch('src')) {
      if (change.filename?.endsWith('.ts')) await execute();
    }
  },
});
await program.parseAsync();
```

- `--watch` calls your hook with the resolved `command`, positional `args`, parsed `flags` and an `execute()` callback. The hook owns the first execution, change detection and shutdown. Await each execution to serialize work. A failed execution reports the error and sets the exit status. The next attempt starts with a clean status. Cancellation rejects `execute()` with `CancelledError` and sets status 130, including with `--trace --json`. Let cancellation unwind the hook or close the watcher and return. The hook can set a final status on shutdown.
- `--trace` prints a tree to stderr. Each execution gets a fresh capture alongside existing host sinks. With JSON output the default handler writes one `{ ok, value, tracing }` or `{ ok, error, tracing }` document to stdout. Quiet and JSONL output keep their normal shapes. A custom `onResult` can use `ctx.tracing` or delegate to `defaultOnResult`. Trace records can contain actor and tenant identifiers. Keep private data out of span labels.
- `--token` uses the registered `authResource` from `@ontrails/permits`. An explicit `resolvePermitFromToken` takes precedence. Input fields named `token`, `watch` or `trace` stay with their trail when they collide with a preset.
- `launchCredentials: { permit }` or `{ token }` sets the identity the CLI runs as when the caller passes no permit flag. A permit returned by `createContext` is discarded. `assertedKinds` sets whether fixed permits are accepted once the app declares an `auth` resource, and the scopes they may hold.
- `ctx.progress` messages and counters go to stderr in text mode. The default renderer stays silent for quiet or structured output. A callback from `createContext` retains control of progress.

## Multiselect flags

Schema fields such as `z.array(z.enum(['cli', 'mcp', 'http']))` derive a bounded multiselect flag. The shared CLI argv normalizer lets adapters accept both contiguous and repeated forms; Commander applies it automatically:

```bash
myapp create --surfaces cli mcp http
myapp create --surfaces cli --surfaces mcp --surfaces http
```

The first matching token after the flag is its explicit value. After that first value, additional collection stops before known child routes or values outside the declared choices. Adopters do not need custom parsing or surface configuration for either form.

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/cli@0.9.0 @ontrails/commander@0.9.0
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

## Bare interactive invocation

Configure `defaultAction` to handle a successful root invocation with no subcommand or positional arguments. Set `ttyOnly: true` for interactive programs so piped or redirected invocations print root help instead of starting a TUI.

```typescript
import { surface } from '@ontrails/commander';
import { graph } from './app';

await surface(graph, {
  defaultAction: {
    action: ({ program }) => {
      const profile = program.opts().profile ?? 'default';
      console.log(`Opening dashboard for ${profile}`);
      // Start your interactive dashboard here.
    },
    ttyOnly: true,
  },
  configureProgram: (program) => {
    program.option('--profile <name>', 'Active profile');
  },
});
```

The default action is opt-in and does not replace command parsing. Help, version, unknown commands, invalid options and subcommand exit behavior remain Commander-owned. The callback receives `isInteractive` and the parsed root program, so root options configured with `configureProgram` are available through `program.opts()`.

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
