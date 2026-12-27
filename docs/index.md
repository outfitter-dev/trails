---
description: Routes readers of the Trails docs by what they are trying to do, from understanding the idea and building a first app to lookup, migration and contributing.
---

# Trails Documentation

Trails is a contract-first TypeScript framework: you define a capability once as a [trail](./lexicon.md#trail), and the CLI, MCP, HTTP and RPC surfaces are derived from it. Pick the line that matches what you are doing.

These pages describe the code on `main`, which can be ahead of the version on npm. If an example does not compile against your installed version, read the docs at that version's [release tag](https://github.com/outfitter-dev/trails/tags).

## I am new to Trails

1. [Why Trails](./start/why-trails.md): understand the idea, why it holds and what it costs, in a few minutes.
2. [Getting Started](./start/getting-started.md): create an app, write and test a trail, open it on a second surface and query its contract.
3. [Start Here](./start/README.md): see what to learn next, in order, with the outcome of each step.

## I know what I need

These are the pages readers ask for most.

- **Fix an error you are seeing.** [Troubleshooting](./guides/troubleshooting.md) is organized by the message on your screen.
- **Handle a failure.** [Results and errors](./concepts/results-and-errors.md) shows which error class to return and the exit code or status each surface gives the caller.
- **Test a trail.** [Testing](./guides/testing.md) runs examples as tests and adds scenarios and surface harnesses.
- **Use a database or API client.** [Resources](./guides/resources.md) declares it once, with a mock for tests.
- **Configure an app.** There is no separate configuration section yet. The [config guide](../packages/config/README.md) covers schemas, profiles and which value wins. The [Trails CLI reference](../apps/trails/README.md) covers app selection and workspaces.
- **Install or update the CLI.** [Installation](./start/getting-started.md#installation) covers Homebrew, workspaces and manual package installs.
- **Look up an export.** The [API reference](./reference/api-reference.md) lists every public name by import path.
- **Leave the 1.0 beta line.** [Migrate to 0.x](./releases/migrate-to-0x.md) moves the package versions of an existing app.

## Pages

Each section has an index that lists its pages and suggests where to begin.

- [Start](./start/README.md): build a first app, then follow the guides in the order your app needs them.
- [Concepts](./concepts/README.md): learn the model behind what you see, and where its limits are.
- [Guides](./guides/README.md): finish one task, such as testing, storing records, sending to a queue or requiring a permit, or read a complete example app.
- [Surfaces](./surfaces/README.md): open the same trails on the CLI, MCP, HTTP, RPC, a TypeScript library, a terminal interface or Cloudflare Workers.
- [Reference](./reference/README.md): look up an exact export, command, test helper, graph API or table.
- [Migration](./migration/README.md): change an existing app when a contract, name or artifact has changed.
- [Releases](./releases/README.md): move between release lines or run a release.
- [Direction](./project/README.md): see what has shipped and what is under consideration.
- [Contributing](./contributing/README.md): change, check and release Trails itself.
- [Archive](./archive/README.md): read the records of past releases, renames and tool upgrades.
- [Lexicon](./lexicon.md): find the meaning of any Trails term, and the words Trails avoids.
- [Tenets](./tenets.md): read the principles every design decision is held to.
- [Decision records](./adr/README.md): find an accepted decision and its reasons in the generated index.
- [Draft decisions](./adr/drafts/README.md): see which decisions are proposed and not yet accepted.
