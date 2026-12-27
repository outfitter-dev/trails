# Trails

Trails is a contract-first TypeScript framework for [Bun](https://bun.sh). You define a capability once as a [trail](./docs/lexicon.md#trail): typed input, typed output, examples, and the code that does the work. Trails derives the CLI command, the MCP tool, the HTTP route and the JSON-RPC method from that one definition.

Every [surface](./docs/lexicon.md#surface) reads the same contract, so there is no second copy of a parameter name, a validation rule or an error for one of them to get wrong. Making the surfaces drift apart takes more work than keeping them aligned.

## Try it

You need Bun. The commands below create an app from the published `0.9.0` packages and run its first trail.

```bash
bunx @ontrails/trails@0.9.0 create my-app --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
cd my-app
bun install
bun bin/cli.ts hello --name Ada
```

`create` lists the files it wrote, and `bun install` reports what it installed. The last command prints:

```json
{
  "message": "Hello, Ada!"
}
```

`create` needs a [permit](./docs/lexicon.md#permit): the identity and scopes a command runs with. Trails commands that write files ask you to name that authority instead of assuming it.

Nobody wrote a `hello` command or a `--name` flag. This is the whole definition, in `src/trails/hello.ts`:

```typescript
import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

export const hello = trail('hello', {
  description: 'Say hello',
  examples: [
    {
      expected: { message: 'Hello, world!' },
      input: {},
      name: 'Default greeting',
    },
    {
      expected: { message: 'Hello, Trails!' },
      input: { name: 'Trails' },
      name: 'Named greeting',
    },
  ],
  implementation: (input) => {
    const name = input.name ?? 'world';
    return Result.ok({ message: `Hello, ${name}!` });
  },
  input: z
    .object({
      name: z.string().optional(),
    })
    .default({}),
  intent: 'read',
  output: z.object({
    message: z.string(),
  }),
});
```

The schemas, the intent and the examples are the contract. The [`implementation`](./docs/lexicon.md#implementation) is the code that makes the trail runnable: it receives validated input and returns a [`Result`](./docs/lexicon.md#other-plain-terms), a value or an error, and never throws.

## What one definition gives you

Each row below comes from the trail above. None of it is written separately.

| From the trail | You get |
| --- | --- |
| The ID `hello` and the `input` schema | The CLI command `hello` with a `--name` flag and `--help` text |
| The `examples` | Tests. `bun test` in the new app runs both examples as assertions, with no test written by hand |
| The same ID and schemas, after `trails add surface mcp` | A tool for agents over [MCP](https://modelcontextprotocol.io), named `my_app_hello`, with a JSON Schema for its input and output |
| `intent: 'read'` | `readOnlyHint` on the MCP tool, and `GET` as the derived HTTP method |
| The `examples`, again | Sample calls attached to the MCP tool, so an agent can see how to use it |
| An error class such as `NotFoundError` | Exit code 2 on the CLI, status 404 over HTTP, and category `not_found` over MCP |

CLI, MCP, HTTP and RPC (JSON-RPC 2.0, hosted on a Bun WebSocket server) all ship today. So does a library surface, which renders the same trails as typed TypeScript functions.

[Getting Started](./docs/start/getting-started.md) builds on the same app. If you ran the commands above, skip its first step. You write a trail of your own, watch its examples run as tests, open it as an MCP tool without changing it, and query its compiled contract. Every command on that page was run against the published packages.

## Read an app you did not write

The claim that the contract is the source of truth has a test: someone who has never seen an app's source should be able to use it from the contract alone. Agents are in that position all the time.

A Trails app commits a [`trails.lock`](./docs/lexicon.md#trailslock), a generated file that holds every trail, schema, example and relationship. This repository includes [`switchback`](./examples/switchback), a feature-flag app. Without opening its source, ask its lock what it contains:

```bash
git clone https://github.com/outfitter-dev/trails.git
cd trails
bun install
cd examples/switchback
bun ../../apps/trails/bin/trails.ts wayfind --overview
```

```text
Trails      13
Examples    28
Resources   2
Signals     0
Entities    0
Trailheads  0
Versions    0

Source: trails.lock (locked)
Drift: absent
```

Thirteen trails and twenty-eight examples, all read from the committed lock. Drift is `absent` until you compile the app on your own machine, because there is nothing yet to compare the lock with. Now ask about one trail (the answer below is trimmed to the parts discussed):

```bash
bun ../../apps/trails/bin/trails.ts wayfind flag.get --describe
```

```json
{
  "result": {
    "entity": {
      "cli": { "path": ["flag", "get"] },
      "description": "Show one flag definition by key, including archived flags",
      "exampleCount": 2,
      "examples": [
        {
          "description": "The full definition includes the ordered rules",
          "input": { "key": "dark-mode" },
          "kind": "success",
          "name": "Show a flag definition"
        },
        {
          "description": "Unknown keys are not found",
          "error": "NotFoundError",
          "input": { "key": "does-not-exist" },
          "kind": "error",
          "name": "Unknown flag is not found"
        }
      ],
      "id": "flag.get",
      "input": {
        "properties": {
          "key": { "description": "Flag key to look up", "type": "string" }
        },
        "required": ["key"],
        "type": "object"
      },
      "intent": "read",
      "kind": "trail",
      "resources": ["flags"]
    }
  }
}
```

That is enough to make a call and to know what failure looks like. The command is `flag get`, it takes a `key`, it only reads, and an unknown key is a `NotFoundError`. Try the failing example from the lock:

```bash
bun bin/switchback.ts flag get does-not-exist; echo "exit code: $?"
```

```text
Error: Flag "does-not-exist" not found
exit code: 2
```

The lock said `NotFoundError`, and the CLI answered with the exit code that category maps to. [Getting Started](./docs/start/getting-started.md#add-a-second-surface) shows the same kind of error reaching an agent over MCP.

## What to do next

- **Build something.** Follow [Getting Started](./docs/start/getting-started.md), then the [journey page](./docs/start/README.md) for what to learn after it.
- **Understand the idea first.** [Why Trails](./docs/start/why-trails.md) is a short page on why the surfaces stay aligned and what that costs.
- **Look something up.** The [documentation index](./docs/index.md) routes by task, and the [lexicon](./docs/lexicon.md) defines every term.

## Working with a coding agent

Trails ships a skill that gives a coding agent the lexicon, patterns, error taxonomy, surface wiring and testing guidance.

For Claude Code, add the marketplace and install the plugin:

```bash
claude plugin marketplace add outfitter-dev/trails
claude plugin install trails@trails
```

For Codex, Cursor and others, install the skill in the target agent profile:

```bash
npx skills outfitter-dev/trails
```

That command changes the selected local skill install.

## Packages

<!-- packages:list:start -->
<!-- GENERATED from `description` and `trails.family` in each package.json: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

### Core

Every app starts here.

| Package | What it does |
| --- | --- |
| [`@ontrails/core`](./packages/core) | Contracts for typed, agent-ready TypeScript: trails, Result, errors, resources, signals and the topo. |

### Operator app

The command that creates and looks after an app.

| Package | What it does |
| --- | --- |
| [`@ontrails/trails`](./apps/trails) | The `trails` command: create, compile, validate, explore, check and deploy Trails apps. |

### Surfaces

Each surface opens the same trails to a different caller.

| Package | What it does |
| --- | --- |
| [`@ontrails/cli`](./packages/cli) | Command model for the CLI surface: flags, arguments and output derived from trail contracts. |
| [`@ontrails/client`](./packages/client) | Typed HTTP and WebSocket client generated from a committed app lock, with contract drift detection. |
| [`@ontrails/http`](./packages/http) | HTTP surface for Trails: derived routes, a Web Fetch kernel, a Bun host and OpenAPI output. |
| [`@ontrails/library`](./packages/library) | Library surface for Trails: call trails as typed functions, or generate an importable package. |
| [`@ontrails/mcp`](./packages/mcp) | MCP surface for Trails: tools, annotations and progress derived from trail contracts. |
| [`@ontrails/rpc`](./packages/rpc) | JSON-RPC 2.0 surface for Trails, with a derived method table, `trails.*` session methods and hosts for Bun WebSocket and stdio. |
| [`@ontrails/tui`](./packages/tui) | Renderer-independent terminal UI surface for Trails: actions, adapter lifecycle, reactive reads and terminal protocol helpers. |

### Resources and runtime

What trails use while they run.

| Package | What it does |
| --- | --- |
| [`@ontrails/blob`](./packages/blob) | Provider-neutral blob resources for Trails, with byte and stream bodies, a memory mock and binding conformance cases. |
| [`@ontrails/config`](./packages/config) | Config resolution for Trails apps: profiles, resource config schemas and diagnostics. |
| [`@ontrails/deploy`](./packages/deploy) | Provider-neutral deploy facts for Trails, derived from the topo into `trails.lock`. |
| [`@ontrails/kv`](./packages/kv) | Provider-neutral key-value resources for Trails, with a memory mock and binding conformance cases. |
| [`@ontrails/observability`](./packages/observability) | Log and trace sinks for Trails, with trace rendering, local trace queries (`/dev`) and OpenTelemetry export (`/otel`). |
| [`@ontrails/permits`](./packages/permits) | Permits for Trails: the permit model, scope enforcement, JWT verification and login. |
| [`@ontrails/queue`](./packages/queue) | Provider-neutral queue producers for Trails, with a recorder mock and binding conformance cases. |
| [`@ontrails/store`](./packages/store) | Backend-agnostic stores for Trails: schema-derived tables, typed accessors and adapter support. |

### Graph and governance

Topography maps the app, Wayfinder navigates the map, Warden enforces the rules and Regrade migrates the code. Wayfinder is part of `@ontrails/topography`.

| Package | What it does |
| --- | --- |
| [`@ontrails/regrade`](./docs/reference/api/regrade.md) | Migration reports and safe rewrites for apps that move to a newer Trails. |
| [`@ontrails/source`](./packages/source) | Shared source-code parsing, walking, edits and Trails syntax helpers. |
| [`@ontrails/topography`](./packages/topography) | The saved graph of a Trails app: lockfiles, semantic diffs, and the Wayfinder queries that read them. |
| [`@ontrails/warden`](./packages/warden) | Convention rules, drift detection and CI output for Trails apps. |

### Testing and adapter authoring

What you use to test an app or write an adapter.

| Package | What it does |
| --- | --- |
| [`@ontrails/adapter-kit`](./packages/adapter-kit) | Authoring kit for Trails adapters: metadata, scaffolding and checks. |
| [`@ontrails/testing`](./packages/testing) | Contract tests for Trails apps: `testAll()`, examples as assertions, and a harness for each surface. |

### Adapters

Each adapter connects Trails to one library or host.

| Package | What it does |
| --- | --- |
| [`@ontrails/cloudflare`](./adapters/cloudflare) | Run Trails apps on Cloudflare Workers: HTTP, queues and schedules, with bindings for D1, KV, R2, queues and email. |
| [`@ontrails/commander`](./adapters/commander) | Commander adapter for the Trails CLI surface. |
| [`@ontrails/drizzle`](./adapters/drizzle) | Drizzle SQLite and Postgres adapters for Trails stores, with typed and read-only bindings. |
| [`@ontrails/hono`](./adapters/hono) | Hono adapter for the Trails HTTP surface. |
| [`@ontrails/logtape`](./adapters/logtape) | LogTape adapter for Trails log records, with categories preserved. |
| [`@ontrails/pino`](./adapters/pino) | Pino adapter for Trails log records, with flush support. |
| [`@ontrails/vercel-tui`](./adapters/vercel-tui) | Vercel Labs `tui` renderer for the Trails terminal UI surface. |
| [`@ontrails/vite`](./adapters/vite) | Vite adapter for opening Trails surfaces inside Vite projects. |
<!-- packages:list:end -->

## Documentation

The [documentation index](./docs/index.md) is organized by what you are trying to do.

## Development

To work on Trails itself, see [Contributing to Trails](./docs/contributing/README.md).

```bash
bun run build          # Build all packages
bun run test           # Run all tests
bun run lint           # Lint with oxlint
bun run typecheck      # TypeScript strict mode
```

## Status

Trails is pre-1.0. The current release is `0.9.0` on the npm `latest` tag, and all `@ontrails/*` packages are versioned together. The docs on `main` can describe changes that are not in a release yet. Within 0.x, patch releases keep compatibility and minor releases may include documented breaking changes. The standalone `trails` CLI also installs through Homebrew; see [Installation](./docs/start/getting-started.md#installation). Apps on the earlier 1.0 beta line should use the [0.x migration guide](./docs/releases/migrate-to-0x.md). [Horizons](./docs/project/horizons.md) describes the direction from here.
