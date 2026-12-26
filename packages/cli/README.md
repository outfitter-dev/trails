# @ontrails/cli

Framework-agnostic CLI command model for Trails. Import command derivation from `@ontrails/cli`; import the Commander runtime adapter from `@ontrails/commander`.

## Usage

```typescript
import { trail, topo, Result } from '@ontrails/core';
import { surface } from '@ontrails/commander';
import { z } from 'zod';

const greet = trail('greet', {
  input: z.object({ name: z.string().describe('Who to greet') }),
  implementation: (input) => Result.ok(`Hello, ${input.name}!`),
});

const graph = topo('myapp', { greet });
await surface(graph);
```

```bash
$ myapp greet --name World
Hello, World!

$ myapp greet --help
Usage: myapp greet [options] [name]

Arguments:
  name                  Who to greet

Options:
  --name <value>        Who to greet
  --input <value>       Path to a JSON file (or `-` for stdin) to merge before
                        explicit positional args and flags
  --input-json <value>  JSON object to merge before explicit positional args and
                        flags
  -h, --help            display help for command
```

For more control, build the commands yourself:

```typescript
import { deriveCliCommands } from '@ontrails/cli';
import { toCommander } from '@ontrails/commander';

const commands = deriveCliCommands(graph);
if (commands.isErr()) throw commands.error;

const program = toCommander(commands.value, { name: 'myapp' });
program.parse();
```

`deriveCliCommands` returns `Result<CliCommand[], Error>`. Use `toCommander` with `commands.value` on success, or write your own adapter. Invalid command models are rejected before adapter wiring, including duplicate CLI paths and nested commands that redefine an inherited multiselect flag.

## Shell completions

Use `deriveCliCompletions` with the same commands you pass to the adapter. The last word is the prefix at the cursor. Include an empty string after a space.

```typescript
import { deriveCliCommands, deriveCliCompletions } from '@ontrails/cli';

const model = deriveCliCompletions(deriveCliCommands(graph).unwrap(), 'myapp');
const candidates = model.suggest(['greet', '--na']);
const script = model.render('fish').unwrap();
```

The Bash, Zsh and Fish scripts call `myapp completions __complete` with one `--args=<word>` per word after the executable. Enable `completions: true` in `@ontrails/commander` or pass those words to `suggest()` in your own adapter and print one match per line. Suggestions follow command paths, aliases, flags and bounded choices without running trail implementations.

## Execution presets

Pass `tracePreset()`, `watchPreset()` and `tokenPreset()` to the [Commander adapter](../../adapters/commander/README.md#trace-watch-token-and-progress) to enable those flags independently. The command model distinguishes preset roles from trail input fields. Adapters can supply per-execution progress and trace records through `CliCommandExecuteOptions`. The default result handler includes trace records in a single JSON document when requested.

## Interactive input

Install `@clack/prompts` in the host and opt in through the `@ontrails/cli/clack` subpath. The main CLI module does not load Clack.

```typescript
import { outputModePreset } from '@ontrails/cli';
import { resolveInputWithClack } from '@ontrails/cli/clack';
import { surface } from '@ontrails/commander';

await surface(graph, {
  presets: [outputModePreset()],
  resolveInput: resolveInputWithClack,
});
```

The resolver prompts for missing required values when both stdin and stdout are terminals. It preserves supplied values, optional fields and defaults. Enum options use a selector. Mark a string with `z.string().meta({ writeOnly: true })` to mask its prompt. Masking protects terminal entry only. Keep secrets out of command arguments, logs and outputs.

Ctrl+C returns a `CancelledError`. Piped commands, machine output (`--json` or `--jsonl`), quiet mode and `--no-input` skip prompting and return a `ValidationError` listing missing fields. The prompt switch is independent of `--input <path|->`. With a resolver enabled, pass a schema field named `noInput` inside structured input to distinguish it from the switch.

## App sign-in

Declare the issuer, expected audience and registered public native client once. `authLogin` contributes the canonical CLI trail before topo construction. The client registration must allow the listed grants and loopback redirect.

```typescript
import { topo } from '@ontrails/core';
import { authLogin } from '@ontrails/permits';
import { surface } from '@ontrails/commander';

const identity = authLogin({
  adapter: 'jwt',
  issuer: 'https://auth.example.com',
  audience: 'https://api.example.com',
  login: {
    clientId: 'myapp-cli',
    grantTypes: [
      'authorization_code',
      'refresh_token',
      'urn:ietf:params:oauth:grant-type:device_code',
    ],
    redirectUris: ['http://127.0.0.1/callback'],
    resource: 'https://api.example.com',
    scopes: ['openid', 'offline_access', 'items:read'],
  },
});

const graph = topo('myapp', identity);
await surface(graph);
```

```bash
myapp auth login --help
myapp login
myapp auth login
myapp auth login --device
myapp logout
myapp auth logout
myapp auth logout --json
myapp auth status
myapp auth status --json
```

Eligible apps expose `<app> login` and `<app> logout` by default as top-level CLI shortcuts mapped directly onto the `auth.login` and `auth.logout` trails (retaining trail identity, flags, host resources, and `--json` behavior under [ADR-0050](../../docs/adr/0050-surface-accommodations-preserve-trail-identity.md)). To disable the default shortcuts while keeping `<app> auth login` and `<app> auth logout`, pass `cliShortcuts: false` in `surfaceOverlay({ cliShortcuts: false })` or in `deriveCliCommands` / `createProgram` options. Warden's `cli-command-route-coherence` rule reports an error if an app command or alias collides with `login` or `logout`.

Plain login opens a browser for S256 PKCE when the issuer, registered client and terminal all support it. A terminal without a usable local browser selects device authorization only when both the issuer and client support that grant. `--device` explicitly requests that flow. Device login shows the verification URL and short code, also offers a prefilled link when supplied by the issuer, and polls automatically until approval. The CLI reports success after saving the credential. Progress goes to stderr, while the trail result contains a token-free receipt.

`myapp auth logout` discovers the issuer's `revocation_endpoint` from metadata and revokes stored tokens where advertised (without requiring client secrets), clears the `credentials` store regardless, and reports whether provider revocation succeeded, completed partially, or only the local store was cleared.

`myapp auth status` inspects the credentials it can find without printing any token. It reports the source it found first (`flag` from `--token`, `--permit` or dev flags, `launch` from the host's `launchCredentials`, `workload` from `<APP>_WORKLOAD_TOKEN`, workload actor tokens or explicit host workload credentials, `environment` from `<APP>_TOKEN`, or `login` from the credentials store), safe metadata (`issuer`, `audience`, `clientId`, `subject`, `scopes`, `expiresAt`, `expired`, `hasRefreshToken`), and which store is in use — explicitly flagging when the `0600` file fallback is active because no OS keychain is available, or when an older file credential still needs cleanup.

Signing in does not authenticate the app's other commands. A trail command runs under a permit flag or the host's `launchCredentials` and nothing else, so `auth status` can report a stored login, `<APP>_TOKEN` or `<APP>_WORKLOAD_TOKEN` while a protected command still fails with `No permit provided`. To use such a token, read it in the host and pass it as `launchCredentials: { token }`. For remote calls, see [`createStoredCredentialSource`](../permits/README.md#browser-login-runtime).

The portable factory declares `auth.login-host`, `auth.logout-host` and `auth.status-host` resources for local interaction, credential inspection, revocation and credential storage. The CLI supplies those hosts and materializes the declared or default `credentialsResource` using `configValues.credentials`. This keeps OS credential and filesystem imports out of app modules served by Workers. The default store uses Bun's OS keychain. A positively unavailable keychain service permits the private-file fallback described in the [permits fieldguide](../permits/README.md#cli-credential-storage). If a completed native write leaves an older file credential that could not be cleared, the CLI reports that cleanup separately and surfaces it in `auth status`. SIGINT cancels the pending flow, and `--dry-run` rejects login and logout before issuer, browser or storage interaction. Unattended terminals return an actionable error so automation can supply workload credentials.

Auth configuration determines graph membership before derivation. The login trail is absent when no eligible remote-login client is declared. A runtime config override that differs from the declaration is rejected. Help, lock and Wayfinder carry the same declared login identity, and its effective surface availability is CLI-only, including when remote bindings use broad selectors.

CLI hosts and tests may supply a `login` option to `deriveCliCommands`, `createProgram` or `surface`. Its `terminal`, `openBrowser`, `onAuthorization`, `write`, `credentials`, `fetch` and `abortSignal` capabilities support controlled local interaction. Deriving commands or rendering help never invokes them. A test can use `createCredentialsMock()` from `@ontrails/permits/credentials` and intercept browser/device approval without reading the user's keychain.

## Launch credentials

`deriveCliCommands`, and the adapters built on it, take the identity a CLI host runs as in `launchCredentials`: a fixed `permit`, or a `token` the surface verifies the same way as `--token`. It applies when the caller passes no permit flag. `createContext` never supplies identity; a permit it returns is discarded. See the [CLI surface guide](../../docs/surfaces/cli.md#identity).

## API

| Export | What it does |
| --- | --- |
| `deriveCliCommands(graph)` | Framework-agnostic command builder, returns `Result<CliCommand[], Error>` |
| `validateCliCommands(commands)` | Validate `CliCommand[]` shapes before wiring a CLI adapter |
| `deriveFlags(schema)` | Extract honest CLI flags from a Zod schema |
| `normalizeCliArgv(commands, argv)` | Normalize framework-owned CLI syntax before adapter parsing |
| `output(data, mode)` | Format output as JSON, JSONL, or text |
| `deriveOutputMode(flags, topoName)` | Derive output mode from flags and topo-derived env vars (`<TOPO>_JSON`, `<TOPO>_JSONL`) |
| `defaultOnResult(ctx, options?)` | Write command output via per-trail text renderers or `output()`, throwing errors for CLI mapping |
| `createOnResult(options?)` | Create an `onResult` callback pre-bound with per-trail text renderers |
| `textRenderer(trail, fn)` | Author a per-trail `text` renderer typed against the trail's output contract |

### `@ontrails/commander`

| Export | What it does |
| --- | --- |
| `surface(graph, options?)` | One-liner: build commands, wire Commander, parse argv |
| `createProgram(graph, options?)` | Build a Commander program without parsing argv |
| `toCommander(commands, options?)` | Connect `CliCommand[]` to a Commander program |

See the [API Reference](../../docs/reference/api-reference.md) for the full list.

## Flag derivation

Flags come from the Zod schema automatically when the field shape can be represented truthfully on the command line. No manual flag definitions.

| Zod type | CLI flag | Notes |
| --- | --- | --- |
| `z.string()` | `--name <value>` | Required |
| `z.boolean()` | `--verbose` | Switch |
| `z.enum(["a","b"])` | `--format <value>` | With choices |
| `z.array(z.enum(["a","b"]))` | `--mode a b` or `--mode a --mode b` | Bounded multiselect |
| `z.array(z.string())` | `--tag <values...>` | Repeatable |
| `z.optional(...)` | `--name [value]` | Optional |

`camelCase` fields become `--kebab-case` flags. `.describe()` becomes help text.

Nested objects and arrays of objects are intentionally omitted from automatic flag derivation. The CLI prefers fewer flags over dishonest flags.

CLI adapters should pass user argv through `normalizeCliArgv(commands, argv)` before parsing. This gives bounded multiselects one framework-owned grammar: contiguous and repeated values are both accepted. The first matching token after a flag is its explicit value; after that first value, additional collection stops before known child routes or values outside the declared choices.

Enum flags can expose standalone boolean aliases when a surface wants pipe-friendly shortcuts without inventing parallel flags. The alias still normalizes to the canonical enum field before the trail input is validated:

```typescript
deriveFlags(z.object({ format: z.enum(['summary', 'json']) }), {
  format: { aliases: { json: 'json' } },
});
```

An adapter such as `@ontrails/commander` will parse `--json` as if the caller had passed `--format json`.

## Positional arguments

When a trail's input schema has exactly one required `string` field with no default, the CLI auto-promotes it to a positional argument instead of a flag:

```typescript
const greet = trail('greet', {
  input: z.object({ name: z.string().describe('Who to greet') }),
  implementation: (input) => Result.ok(`Hello, ${input.name}!`),
});
```

```bash
myapp greet World          # positional
myapp greet --name World   # flag alias is kept for backward compatibility
```

The heuristic is intentionally conservative: multiple required strings stay as flags. To override, declare `args` on the trail:

```typescript
const copy = trail('file.copy', {
  input: z.object({ src: z.string(), dest: z.string() }),
  args: ['src'],
  implementation: (input) => Result.ok({ src: input.src, dest: input.dest }),
});
```

`args` accepts `string[]` for explicit positional order (including string enums), `false` to suppress auto-promotion entirely, or `undefined` (omit) for the heuristic.

```bash
myapp file copy ./readme.md --dest /tmp/readme.md
```

## App auto-discovery

The Trails operator CLI (`trails`) finds your app entry point when you run it without `--module` in a project that does not configure `workspace.apps`:

1. `src/app.ts` (single-app layout)
2. `apps/*/src/app.ts` (monorepo convention)

If exactly one candidate is found, it is used automatically. If multiple candidates are found, the CLI lists them and asks you to choose with `--module`.

```bash
# Auto-discovers src/app.ts — no --module needed
trails topo

# Explicit when multiple apps exist
trails topo --module ./apps/api/src/app.ts
```

Use `findAppModuleCandidates(cwd)` and `findAppModule(cwd, explicit?)` directly for programmatic access. Configured workspaces select an app with `--app <id>` instead.

## Structured input

For every non-empty object input schema, the CLI also exposes:

- `--input-json <json>`
- `--input <path|->`

These channels supply the full input object before positional args and explicit flags are merged on top. Explicit CLI inputs always win on conflict, and the final merged object is still validated once by the trail schema.

```bash
myapp gist create \
  --input-json '{"files":[{"filename":"README.md","content":"Hello"}]}'
```

## Subcommands

Dotted trail IDs derive to full ordered command paths:

- `entity.show` -> `myapp entity show`
- `topo.pin` -> `myapp topo pin`
- `topo.pin.remove` -> `myapp topo pin remove`

Command-path nodes may be both executable and parents, so `myapp topo` and `myapp topo pin` can coexist naturally.

An executable parent can also declare positional args. A token that names a child command routes to the child; any other token goes to the parent's positional arg.

## Per-trail text renderers

Register human-readable `text` formatters keyed by trail ID (`trail.id`) through `textRenderers` on `deriveCliCommands()`, `createProgram()`, `surface()`, `createOnResult()`, or `defaultOnResult(ctx, { textRenderers })`. When output mode resolves to `text`, the registered renderer runs instead of `JSON.stringify`ing object results. When `--json`, `--jsonl`, `--output json`, `--output jsonl`, or `<TOPO>_JSON` / `<TOPO>_JSONL` selects structured output (including `--all --jsonl` pagination streaming), custom text renderers are skipped and raw trail output is emitted unchanged. Trails without a registered renderer keep the default `output()` formatting, `--all` aggregates that omit required schema fields (such as `total` on `paginatedOutput()`) fall back instead of passing a partial shape to a trail-typed renderer, and historical `--trail-version` runs fall back unless an explicit `<trailId>@<version>` renderer is provided.

```typescript
import {
  deriveCliCommands,
  outputModePreset,
  textRenderer,
} from '@ontrails/cli';
import { trail, topo, Result } from '@ontrails/core';
import { z } from 'zod';

const doctor = trail('doctor', {
  input: z.object({}),
  output: z.object({ ok: z.boolean(), summary: z.string() }),
  implementation: () => Result.ok({ ok: true, summary: 'All checks passed' }),
});

const app = topo('myapp', { doctor });
const commands = deriveCliCommands(app, {
  presets: [outputModePreset()],
  textRenderers: {
    [doctor.id]: textRenderer(
      doctor,
      (report) => `${report.ok ? 'OK' : 'FAIL'}: ${report.summary}`
    ),
  },
});
```

## Resource Resolution

Declared resources on each trail are resolved into the context before execution enters the implementation.

## Filtering

```typescript
await surface(graph, { include: ['entity.**'] });
await surface(graph, { exclude: ['dev.**'] });
```

`*` matches one dotted segment and `**` matches any depth. Trails declared with `visibility: 'internal'` stay hidden unless you include their exact trail ID intentionally.

## Derived behavior

The CLI surface derives previously layer-shaped behavior directly from trail schemas:

- Trails whose output matches the pagination pattern (`items`, `hasMore`,
  `nextCursor`) and whose input has a `cursor` field automatically get an
  `--all` flag that walks every page.
- Input fields with a date type, whatever their name, automatically expand date
  shortcuts (`"today"`, `"yesterday"`, `"<N>d"`, `"this-week"`, `"this-month"`)
  to the start of that day, week or month in UTC before validation.

The legacy `autoIterateLayer` and `dateShortcutsLayer` exports were removed in TRL-475; these behaviors are now intrinsic to the CLI surface and require no wiring.

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/cli@0.9.0 @ontrails/commander@0.9.0
```

`@ontrails/cli` owns command derivation. `@ontrails/commander` owns Commander program materialization and parsing.
