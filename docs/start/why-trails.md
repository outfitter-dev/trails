---
description: The idea behind Trails, why one authored contract keeps the CLI, MCP, HTTP and RPC surfaces from drifting apart, and what that design costs.
---

# Why Trails

## The idea

A capability in most apps is written several times. There is the function that does the work, the CLI command that calls it, the HTTP route, the tool definition an agent reads, the tests, and the documentation. Each copy restates the same facts: what the input is called, what is valid, what comes back, what can go wrong. The copies are kept in step by care and review, and over time they drift.

In Trails you write those facts once, in a [trail](../lexicon.md#trail). A trail is a typed unit of work: an input schema, an output schema, an intent, examples, and the [`implementation`](../lexicon.md#implementation) that makes it runnable. Every [surface](../lexicon.md#surface), meaning every boundary where a caller reaches the app, is [derived](../lexicon.md#derive-and-render) from that definition. The CLI command, the MCP tool, the HTTP route and the JSON-RPC method are four renderings of one contract.

The claim is narrow and structural: **drift between surfaces is harder than alignment.** To make the CLI and the MCP tool disagree about a parameter name, you would have to go out of your way, because neither one has a parameter name of its own to get wrong.

## Why it holds

Four constraints do the work. None of them is a convention you have to remember.

**One schema per trail.** Input is validated once, at the boundary, before your code runs. CLI flags, MCP tool parameters, HTTP request handling and help text all read the same schema. There is no second place to rename a field.

**One return type.** An implementation returns a [`Result`](../lexicon.md#other-plain-terms), either a value or an error, and does not throw. Errors belong to a fixed taxonomy, and each surface maps a category to its own form. A `NotFoundError` is exit code 2 on the CLI, a 404 over HTTP, and an error result with category `not_found` over MCP. You choose the error. You do not choose the mapping.

**Implementations do not know their caller.** The implementation receives validated input and a context. It has no request object, no terminal, no session. That is what lets a trail written for the CLI run unchanged as an agent tool.

**Examples are data on the trail.** An example is an input with the result or the error it should produce. The test runner executes it as an assertion. An agent reads the same example to learn how to call the tool. When an example states a result or an error, the behavior an agent reads about is behavior the tests check. The example's name and description are still prose, and nothing checks prose.

A fifth property follows from these. Defining an app has no side effects. Declaring trails and collecting them into a [topo](../lexicon.md#topo), the graph of everything the app can do, opens no port and creates no connection. Surfaces are opened in separate entry files. So the file that defines the topo can be read as the app's manifest, by a person or by a tool, without starting anything. Trails does not stop you from putting other top-level code in that file. The [warden](../lexicon.md#warden), the governance tool, has a rule against opening a surface in a topo module.

## The proof is a stranger

If the contract is the source of truth, someone who has never seen the source should be able to use the app from the contract alone. That is the test Trails sets for itself, and it is where agents come in. An agent is the most common stranger an app meets.

A compiled Trails app carries a [`trails.lock`](../lexicon.md#trailslock): a generated, committed file holding every trail, schema, example and relationship. Asking it about one trail in an app you did not write looks like this:

```bash
trails wayfind flag.get --describe
```

```json
{
  "description": "Show one flag definition by key, including archived flags",
  "examples": [
    { "input": { "key": "dark-mode" }, "kind": "success", "name": "Show a flag definition" },
    { "error": "NotFoundError", "input": { "key": "does-not-exist" }, "kind": "error", "name": "Unknown flag is not found" }
  ],
  "id": "flag.get",
  "input": {
    "properties": { "key": { "description": "Flag key to look up", "type": "string" } },
    "required": ["key"],
    "type": "object"
  },
  "intent": "read"
}
```

That output is trimmed and flattened from a real query against the `switchback` example app. The [README](../../README.md#read-an-app-you-did-not-write) shows the full session. The caller now knows what the trail is for, what to send, that it only reads, and how it fails, before making a call. Agents are not the pitch here. They are the reader that shows whether the contract is complete.

## What it costs

**You author contracts the Trails way.** Schemas are [Zod](https://zod.dev). Implementations return `Result` and do not throw. Infrastructure is declared as a [resource](../guides/resources.md) instead of imported. These are real constraints, and they are the reason the surfaces stay aligned. If you want each surface designed by hand, Trails will be in your way.

**It runs on Bun.** The framework uses Bun APIs for I/O, hashing and storage, so authoring and running a Trails app requires [Bun](https://bun.sh). What the app exposes is standard: a CLI works in any shell, an MCP server with any MCP client, an HTTP surface with any HTTP client.

**Derived surfaces are plainer than hand-built ones.** A derived CLI command or HTTP route follows the rules. You can override a derived name or shape where the default is wrong, and the override shows up in the lock. If most of your surface is overrides, the framework is not helping you.

**It is pre-1.0.** The current release line is 0.x. Patch releases keep compatibility. Minor releases may include documented breaking changes. Pin exact versions in the project and read the [changelog](../../packages/core/CHANGELOG.md) before a minor upgrade.

## What it does not do

- It does not replace a web framework or a CLI library. HTTP is served through Hono or Bun, and the CLI through Commander. Trails sits above them and owns the contract.
- It does not design your web interface. A web app calls trails through HTTP or a [typed client](../../packages/client/README.md).
- It does not make a poorly designed capability good. It makes it hard to expose any capability, good or bad, in several inconsistent ways.
- It does not prove an implementation correct. Examples and the output schema check the cases you wrote down. Anything you did not state is not checked.

## Where to go next

- [Getting Started](./getting-started.md) builds a small app and shows each claim on this page with commands you can run.
- [Tenets](../tenets.md) is the full statement of the principles and the reasoning behind them.
- [Architecture](../concepts/architecture.md) explains how a call travels from a surface to a trail and back.
