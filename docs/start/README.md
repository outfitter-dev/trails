---
description: The order to learn Trails in, from a first tested trail to the guides for composing trails, declaring resources, adding surfaces and checking contracts in CI.
---

# Start Here

This page is the route through the Trails docs for someone building their first app. It has two stages. Each one says what you will have at the end of it. Every page it links to also stands on its own, so you can arrive at any of them from a search.

If you have not read it yet, [Why Trails](why-trails.md) explains the idea in a few minutes. It is optional. The first stage below shows the same thing by running it.

## Start: one trail, two surfaces

**Outcome:** an app created from the published packages, with a [trail](../lexicon.md#trail) you wrote, a passing test you did not have to write, a CLI command and an MCP tool that come from the same definition, and a compiled contract you have queried.

Follow [Getting Started](getting-started.md) from top to bottom. It needs only [Bun](https://bun.sh). Every command on that page was run against the published release, and the output shown is what the commands printed.

You are done with this stage when `bun test` passes with your trail's examples in it and `bunx trails wayfind --overview` reports the app from its lock.

If a command fails on the way, look up its message in [Troubleshooting](../guides/troubleshooting.md).

## Build: the authoring loop

**Outcome:** you can add capability to the app without leaving the contract. These pages are ordinary guides. Read them in the order your app needs them.

The loop itself is short. Specify the trail: its schemas and [examples](../guides/testing.md#the-core-idea). Implement it until the examples pass. Then tighten the contract with error examples, intent and declared dependencies until the [warden](../lexicon.md#warden) has nothing to report.

| When you need to | Read | You will be able to |
| --- | --- | --- |
| Test beyond the examples | [Testing](../guides/testing.md) | Add edge-case scenarios and run a trail through the CLI, MCP and HTTP test harnesses |
| Handle failure | [Results and errors](../concepts/results-and-errors.md) | Return the right error class, pass it between trails, and recover with a detour |
| Use a database, cache or API client | [Resources](../guides/resources.md) | Declare a resource (an infrastructure dependency with a lifecycle) with a mock, so trails stay testable without configuration |
| Store records | [Stores](../guides/stores.md) | Keep records in SQLite or a JSON file, and derive the trails that create, read, update and delete them |
| Call one trail from another | [Composing trails](../guides/composing-trails.md) | Declare `composes`, call `ctx.compose()`, pass errors through and run calls in parallel |
| React to something that happened | [Signals](../guides/signals.md) | Declare a typed [signal](../lexicon.md#signal) and wire the trails that fire and consume it |
| Restrict who can run a trail | [Permits guide](../guides/permits.md) | Require scopes on a trail and resolve a [permit](../lexicon.md#permit) from a token |
| Let people sign in | [Sign-in](../guides/sign-in.md) | Accept tokens from an identity provider and add `login` to the CLI |
| Sketch trails before you build them | [Draft state](../guides/draft-state.md) | Test drafts apart from the app, and promote them when they are ready |
| Shape the command line | [CLI surface](../surfaces/cli.md) | Control flags, positional arguments, output modes and exit codes |
| Tune what agents see | [MCP surface](../surfaces/mcp.md) | Control tool names, annotations and which trails are exposed |
| Serve agents at a URL | [MCP over HTTP](../surfaces/mcp-http.md) | Host the MCP tools on Bun and check a credential on every request |
| Serve HTTP | [HTTP surface](../surfaces/http.md) | Derive routes and verbs from trail IDs and intent, and map errors to status codes |
| Call the app from TypeScript | [Typed clients](../../packages/client/README.md) | Generate a client from the app's lock and detect contract drift |
| Check contracts in CI | [Warden](../guides/warden.md) | Fail a build when source and `trails.lock` disagree or a rule is broken |
| Read an app you did not write | [Wayfinder](../../packages/topography/README.md#wayfinder-graph-reads) | Query trails, contracts, dependencies and impact from a committed lock |

To see these working together, read one of the complete example apps in this repository: [Switchback](../../examples/switchback/README.md) (feature flags), [Packlist](../../examples/packlist/README.md) (gear lists and a store), [Junction](../../examples/junction/README.md) (an HTTP webhook relay), [Lookout](../../examples/lookout/README.md) (an uptime monitor with schedules and signals) and [Stash](../../examples/stash/README.md) (self-hosted gists).

## Not on this route yet

A third stage, Ship, will cover packaging and deploying an app. It is left out until there is a path this page can vouch for from start to finish. Until then, [Ship on Cloudflare](../guides/ship-on-cloudflare.md) and the [library surface](../../packages/library/README.md) document two ways to distribute an app. The Cloudflare guide has been run up to the deploy itself, but not against a real account. The [Trails CLI reference](../../apps/trails/README.md) covers the operator commands.

## Pages

These pages belong to this section. The other guides linked above belong to their own sections.

- [Why Trails](why-trails.md): understand the idea, why it holds and what it costs before you write any code.
- [Getting Started](getting-started.md): go from an empty directory to a tested trail on two surfaces, with its contract queried.
- [Example apps](../../examples/README.md): choose a complete app to read or run, by the part of Trails it shows.

## Other ways in

- [Troubleshooting](../guides/troubleshooting.md) starts from an error message and ends with a confirmed fix.
- The [documentation index](../index.md) routes by what you are trying to do.
- The [lexicon](../lexicon.md) defines every Trails term.
- [Architecture](../concepts/architecture.md) explains how a call travels from a surface to a trail and back.
