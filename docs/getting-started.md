---
description: Create a Trails app from the published packages, write and test a trail, expose it as an MCP tool as well as a CLI command, and read the compiled contract.
---

# Getting Started

This page takes you from an empty directory to a working app. By the end you will have written one [trail](./lexicon.md#trail) (a typed unit of work), run it from the command line, tested it from its own examples, exposed it to agents over MCP without writing it a second time, and queried the contract that describes it.

You need [Bun](https://bun.sh). Every command and output block below was run with Bun 1.4.4 against the published `0.9.0` packages. Where output is shortened, the block says so.

## Create the app

```bash
bunx @ontrails/trails@0.9.0 create my-app --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
cd my-app
bun install
```

`create` prints the list of files it wrote. `create` needs a permit. A [permit](./lexicon.md#permit) is the identity and scopes a trail runs with, and Trails commands that write files ask you to name that authority instead of assuming it. Here you grant `project:write` to a local identity you made up. `actors` lists who else is acting on that identity's behalf; an empty list means nobody is recorded.

The files that matter for now:

| File | What it holds |
| --- | --- |
| `src/trails/hello.ts` | One trail, `hello`, generated as a starting point |
| `src/app.ts` | The [topo](./lexicon.md#topo): the graph that collects the app's trails |
| `bin/cli.ts` | The entry file that opens the CLI [surface](./lexicon.md#surface), the boundary where callers reach the trails |
| `__tests__/examples.test.ts` | One test file that runs every example on every trail |

## Run the trail

```bash
bun bin/cli.ts hello --name Ada
```

```json
{
  "message": "Hello, Ada!"
}
```

Nobody wrote a `hello` command or a `--name` flag. Both come from the trail in `src/trails/hello.ts`:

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

Everything here is the contract except one field. `input` and `output` are [Zod](https://zod.dev) schemas. [`intent`](./lexicon.md#other-plain-terms) says what the trail does to the world: `read`, `write` or `destroy`. [`examples`](./testing.md#the-core-idea) are sample inputs with the results they should produce. The [`implementation`](./lexicon.md#implementation) is the code you write to make the trail runnable. It receives input that has already been validated and returns a [`Result`](./lexicon.md#other-plain-terms), which is either `Result.ok(value)` or `Result.err(error)`. Implementations do not throw.

## Test it

```bash
bun test
```

```text
bun test v1.4.4 (38afee6c8)

 8 pass
 0 fail
 6 expect() calls
Ran 8 tests across 1 file. [153.00ms]
```

You have not written a test. The generated test file hands the topo to `@ontrails/testing`, which runs each example as an assertion and checks the structure of the app around them. The two examples on `hello` account for four of those eight tests: each one is run, and its result is checked against the output schema. The [Testing guide](./testing.md) covers what the rest check.

## Write your own trail

Create `src/trails/peak.ts`:

```typescript
import { NotFoundError, Result, trail } from '@ontrails/core';
import { z } from 'zod';

const peaks: Record<string, { elevationM: number; name: string }> = {
  rainier: { elevationM: 4392, name: 'Mount Rainier' },
  whitney: { elevationM: 4421, name: 'Mount Whitney' },
};

export const show = trail('peak.show', {
  description: 'Look up a peak by its short name',
  examples: [
    {
      expected: { elevationM: 4392, name: 'Mount Rainier' },
      input: { id: 'rainier' },
      name: 'Known peak',
    },
    {
      error: 'NotFoundError',
      input: { id: 'olympus' },
      name: 'Unknown peak',
    },
  ],
  implementation: (input) => {
    const peak = peaks[input.id];
    if (!peak) {
      return Result.err(new NotFoundError(`No peak named "${input.id}"`));
    }
    return Result.ok(peak);
  },
  input: z.object({
    id: z.string().describe('Short name of the peak, such as "rainier"'),
  }),
  intent: 'read',
  output: z.object({
    elevationM: z.number().describe('Summit elevation in metres'),
    name: z.string(),
  }),
});
```

The second example states a failure: asking for a peak that is not in the table returns a `NotFoundError`. That is part of the contract too.

Add the module to the topo. In `src/app.ts`, import it and pass it to `topo()`. Leave the rest of the file as it is:

```typescript
import * as hello from './trails/hello.js';
import * as peak from './trails/peak.js';

export const app = topo('my-app', hello, peak);
```

Run it:

```bash
bun bin/cli.ts peak show rainier
```

```json
{
  "elevationM": 4392,
  "name": "Mount Rainier"
}
```

The dotted trail ID `peak.show` became the command `peak show`. Because `id` is the only required string field, the CLI also accepts it as a positional argument, so `peak show rainier` and `peak show --id rainier` are the same call. The help text is derived from the schema:

```bash
bun bin/cli.ts peak show --help
```

```text
Usage: my-app peak show [options] [id]

Look up a peak by its short name

Arguments:
  id                    Short name of the peak, such as "rainier"

Options:
  --id <value>          Short name of the peak, such as "rainier"
  (remaining options trimmed)
```

Now the failure:

```bash
bun bin/cli.ts peak show olympus; echo "exit code: $?"
```

```text
Error: No peak named "olympus"
exit code: 2
```

You did not choose that exit code. `NotFoundError` belongs to a fixed error taxonomy, and each surface maps a category to its own form. On the CLI, not-found is exit code 2.

Run the tests again:

```bash
bun test
```

```text
bun test v1.4.4 (38afee6c8)

 11 pass
 0 fail
 9 expect() calls
Ran 11 tests across 1 file. [154.00ms]
```

Three more tests, and you did not open the test file: each example runs as a test, and a third checks the successful result against the output schema. Both examples on `peak.show` now run on every `bun test`, including the one that expects an error.

## Add a second surface

The CLI is one surface. Add [MCP](https://modelcontextprotocol.io), the protocol agents use to call tools:

```bash
bunx trails add surface mcp --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
bun install
```

The first command prints:

```json
{
  "created": "bin/mcp.ts",
  "dependency": "@ontrails/mcp"
}
```

It wrote `bin/mcp.ts` and added `@ontrails/mcp` to `package.json`, and `bun install` fetched it. The new file is nine lines that open the same topo on a different surface. No trail changed.

An MCP server speaks JSON-RPC over stdin and stdout. You would normally point an agent at `bun bin/mcp.ts`. To see what the agent sees, send the messages by hand. First, list the tools:

```bash
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
  | bun bin/mcp.ts
```

The server answers with one line per request. This is the entry for your trail from the second line, reformatted for reading. The `hello` tool and the output schema are trimmed:

```json
{
  "_meta": {
    "ontrails/examples": [
      {
        "input": { "id": "rainier" },
        "kind": "success",
        "name": "Known peak",
        "provenance": { "source": "trail.examples" },
        "expected": { "elevationM": 4392, "name": "Mount Rainier" }
      },
      {
        "input": { "id": "olympus" },
        "kind": "error",
        "name": "Unknown peak",
        "provenance": { "source": "trail.examples" },
        "error": "NotFoundError"
      }
    ]
  },
  "annotations": { "readOnlyHint": true, "title": "Look up a peak by its short name" },
  "description": "Look up a peak by its short name",
  "inputSchema": {
    "properties": {
      "id": { "type": "string", "description": "Short name of the peak, such as \"rainier\"" }
    },
    "type": "object",
    "required": ["id"]
  },
  "name": "my_app_peak_show"
}
```

Compare it with the trail. The tool name comes from the app name and the trail ID. `readOnlyHint` comes from `intent: 'read'`. The input schema and its descriptions are the Zod schema. The examples you wrote for testing are what the agent reads to learn how to call the tool and what a failure looks like.

Now call the tool with the input that fails:

```bash
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"my_app_peak_show","arguments":{"id":"olympus"}}}' \
  | bun bin/mcp.ts
```

The second line of the answer, reformatted:

```json
{
  "result": {
    "_meta": {
      "ontrails/error": {
        "category": "not_found",
        "message": "No peak named \"olympus\"",
        "name": "NotFoundError",
        "retryable": false,
        "code": -32001,
        "surface": "mcp"
      }
    },
    "content": [{ "type": "text", "text": "No peak named \"olympus\"" }],
    "isError": true
  },
  "jsonrpc": "2.0",
  "id": 2
}
```

It is the same error the CLI reported, in the form MCP expects. Neither the CLI nor the MCP tool holds its own copy of the `id` field's name, the validation rules or the meaning of "not found". Both read the trail.

## Inspect the contract

So far the contract has been visible through each surface. You can also write it to a file. `trails compile` resolves the topo and writes [`trails.lock`](./lexicon.md#trailslock), a generated file you commit. It needs a permit with the `topo:write` scope:

```bash
bun run compile --permit '{"actors":[],"id":"local-dev","scopes":["topo:write"]}'
```

The command prints the lock's hash and path. From here on, questions about the app can be answered from the lock, without importing or running the app's code. The query command is `trails wayfind`:

```bash
bunx trails wayfind --overview
```

```json
{
  "result": {
    "drift": { "status": "aligned" },
    "counts": {
      "entities": 0,
      "examples": 4,
      "resources": 0,
      "signals": 0,
      "surfaces": 0,
      "trailheads": 0,
      "trails": 2,
      "versions": 0
    }
  },
  "source": "locked",
  "view": "overview"
}
```

That block is trimmed to the drift status and the counts, and the next one is trimmed in the same way. `"source": "locked"` means the answer came from `trails.lock`. A drift status of `aligned` means the lock still matches the source. `surfaces` is 0 because the lock does not record which surfaces your entry files open. Ask about one trail:

```bash
bunx trails wayfind peak.show --describe
```

```json
{
  "result": {
    "entity": {
      "cli": { "path": ["peak", "show"] },
      "description": "Look up a peak by its short name",
      "exampleCount": 2,
      "examples": [
        { "expected": { "elevationM": 4392, "name": "Mount Rainier" }, "input": { "id": "rainier" }, "kind": "success", "name": "Known peak" },
        { "error": "NotFoundError", "input": { "id": "olympus" }, "kind": "error", "name": "Unknown peak" }
      ],
      "id": "peak.show",
      "input": {
        "properties": {
          "id": { "description": "Short name of the peak, such as \"rainier\"", "type": "string" }
        },
        "required": ["id"],
        "type": "object"
      },
      "intent": "read",
      "kind": "trail"
    }
  },
  "source": "locked",
  "target": "peak.show",
  "view": "describe"
}
```

This is what someone who has never seen your source would get: what the trail is for, what to send it, what comes back, and how it fails. [Wayfinder](../packages/topography/README.md#wayfind-graph-reads) has more views, including `--contract`, `--deps` and `--impact`.

Because the lock is derived from the source, the two can be compared. Change a trail and the [warden](./lexicon.md#warden), the Trails governance tool, reports the difference until you compile again. If you want to see it, change the `description` on `peak.show` and run:

```bash
bunx trails warden
```

```text
Selection: standalone-app (cwd) at /home/you/my-app
## Warden Report

**Result: FAIL** | 0 errors, 0 warnings

### Drift
- trails.lock is stale (regenerate with `trails compile`)
```

The path on the first line will be your own. Run the `compile` command again and the report passes. In a repository with CI, that check is what keeps a contract change from merging unreviewed.

## What you have

- One trail that you wrote once, with its schema, examples and implementation in one place.
- A CLI command and an MCP tool for it, both derived from that definition.
- Eleven tests, none of which you wrote as a test.
- A `trails.lock`, ready to commit, that describes the app to people and agents who have not read the source.

The [journey page](./start/README.md) lists where to go from here: composing trails, declaring resources such as a database, opening an HTTP surface, and the reference pages. If you want the reasoning before the next task, read [Why Trails](./why-trails.md).

## Installation

The walkthrough above needs only Bun, because `bunx` fetches the scaffolder and the generated app installs the `trails` command as a development dependency. This section covers the other ways to install Trails.

### The standalone `trails` CLI

The standalone CLI installs through the Outfitter Homebrew tap. After installing or upgrading, run `trails --version` and compare it with the version shown by `brew info trails`. The npm and Homebrew publication steps are separate; check the [release downloads](https://github.com/outfitter-dev/trails/releases) when verifying a particular release.

The formula requires Bun at runtime and installs the CLI's bundled JavaScript plus its platform-specific native parser and resolver dependencies.

```bash
brew install outfitter-dev/tap/trails
trails --version

# Upgrade later
brew update
brew upgrade trails
trails --version

# Remove the CLI
brew uninstall trails
```

If Trails was the only formula you used from the tap, you may also remove the tap after uninstalling. Leave it configured when other installed formulae share it.

```bash
brew untap outfitter-dev/tap
```

### A workspace instead of a standalone app

`create` can scaffold a configured workspace with the app under `apps/my-app`:

```bash
bunx @ontrails/trails@0.9.0 create my-app --workspace --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
```

In a workspace, each app owns its own lock. From the workspace root, compile one app by name:

```bash
bunx trails compile --app my-app --permit '{"actors":[],"id":"local-dev","scopes":["topo:write"]}'
```

A workspace never receives an aggregate root lock. The [Trails CLI reference](../apps/trails/README.md) covers app selection, `--root-dir` and `--module`.

### Packages by hand

To add Trails to an existing project without the scaffolder:

```bash
bun add --exact @ontrails/core@0.9.0 @ontrails/cli@0.9.0 @ontrails/commander@0.9.0 zod

# MCP surface (optional)
bun add --exact @ontrails/mcp@0.9.0

# HTTP surface (optional)
bun add --exact @ontrails/http@0.9.0 @ontrails/hono@0.9.0

# Testing (development dependency)
bun add --exact -d @ontrails/testing@0.9.0
```

The `@ontrails/*` packages are versioned together, so pin them all to the same version.

### Release line and version pins

Normal Trails 0.x releases use the npm `latest` tag, and the examples on this page pin exact `0.9.0` versions. Within 0.x, patch releases preserve compatibility and minor releases may include documented breaking changes.

Apps on the earlier 1.0 beta line should use the [0.x migration guide](./releases/migrate-to-0x.md). A normal package upgrade cannot select the numerically lower 0.x version.

### Repair Apps Generated by 0.2.0

This applies only to apps created with the `0.2.0` scaffolder. That release omits a direct `@types/node` development dependency from generated apps. A cold Bun install can select older transitive types and then fail typechecking imports such as `node:fs` and `node:path`.

From the generated app directory (`my-app` for a standalone app, or `my-app/apps/my-app` for a workspace), run:

```bash
bun add --dev '@types/node@^25.5.0'
bun run typecheck
bun test
```

This repair preserves the app's exact Trails `0.2.0` pins. Later generators declare Node types directly; the already-published `0.2.0` package remains unchanged.
