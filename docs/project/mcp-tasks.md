---
description: How Trails would render MCP tasks for long-running trails, and what would make it worth building.
---

# MCP tasks

> A design note, not a commitment. Trails does not support MCP tasks today. This note records the shape so that the work can start quickly when one of the [triggers](#when-to-build-it) fires.

A tool call normally holds the request open until the trail returns. The MCP [tasks extension](https://modelcontextprotocol.io/extensions/tasks/overview) (`io.modelcontextprotocol/tasks`) lets a server answer with a handle instead. The client polls the handle, sends input if the server asks for it, and reads the result later, even after a reconnect. The rules come from [SEP-2663](https://modelcontextprotocol.io/seps/2663-tasks-extension), which is final.

## The model

**A task is a trail invocation with a durable handle.** The trail stays the same: the same input schema, the same `Result`, the same permit. A task changes how the caller waits, not what the trail does. The implementation does not know whether it runs as a task.

| MCP | Trails |
| --- | --- |
| `CreateTaskResult` from `tools/call` | The invocation is stored, and its handle is returned |
| `tasks/get` | Read the stored invocation |
| `tasks/update` | Answer a request for more input |
| `tasks/cancel` | Abort `ctx.abortSignal` for that invocation |
| `statusMessage` | The last message from `ctx.progress` |

Only `tools/call` can become a task. The client must declare the extension on that request, and the server then decides for each call. A client that did not declare it gets an ordinary result. If the trail cannot finish inside a request, the client gets the protocol's missing-capability error (`-32021`).

### The task store is a resource

Task records live in a `resource()` with a `mock`, so `testAll(app)` works without setup and the app chooses the backend. A record holds the handle, the trail ID and version, the validated input, the owner, the status, the timestamps, the expiry, and the final result.

Two rules shape the store:

- The record must be readable before the handle is returned. A store that is only eventually consistent has to wait.
- Something has to keep running the trail after the response is sent. One Bun process can do that itself, but the work is lost if it stops. A Worker needs a queue, a Durable Object, or a workflow. The store alone does not make the work durable, so the runner is part of the design and not a detail of the backend.

### Status comes from the pipeline

Nobody authors a status. Each one follows from what `executeTrail` is doing:

| Status | When |
| --- | --- |
| `working` | The invocation is stored and has not settled |
| `input_required` | The trail asked for more input |
| `completed` | The trail returned a `Result`, `ok` or `err` |
| `cancelled` | The trail stopped because its `abortSignal` was aborted |
| `failed` | The invocation itself broke, for example because its runner was lost |

A `Result.err()` is `completed`, with `isError: true` in the stored tool result. The SEP reserves `failed` for JSON-RPC errors, which matches how the [MCP surface](../surfaces/mcp.md) already separates a trail's failure from a protocol failure. Cancelling is a request and not a promise: a trail that ignores the signal can still complete.

### Asking for input reuses elicitation

A trail that needs more input should have one way to say so. That outcome is being designed separately in [TRL-1483](https://linear.app/outfitter/issue/TRL-1483), and tasks add no second one. The two cases differ only in rendering:

- Before the task exists, the request for input goes through the ordinary retry of `tools/call`. The SEP asks servers to finish those exchanges before they create a task.
- After the task exists, the request appears in `inputRequests`, and the client answers with `tasks/update`. Each key is used once in the life of a task.

Whether the implementation runs again from the start when the answer arrives is the same open question as for elicitation. Tasks must not answer it differently.

### One handle grammar

[ADR-0055](../adr/0055-mcp-stateless-core-on-sdk-v2.md) already says how application state gets a handle: a trail returns it, a later call takes it, and the permit is checked again each time. A `taskId` follows the same rules:

- It is opaque and random, so nobody can guess or list handles.
- It identifies the invocation and grants nothing. Every task request resolves the caller's permit again and compares it with the owner, by issuer, subject, and tenant where there is one, as [ADR-0059](../adr/0059-durable-subscriptions-over-signals.md) does for subscriptions.
- Another caller's handle gets the same answer as an unknown one.

Because the store holds invocations and not MCP messages, HTTP, RPC, and the CLI could later offer the same handle in their own terms. This note does not design those.

## What it needs from the author

The framework can derive everything above except one fact: that a trail may outlive a request. `intent` does not say it, and guessing from past run times would make the contract depend on history. So a trail needs one declaration, off by default, which Warden can check against a configured store and runner. The name and shape of that field are left open.

## What to do until then

Write two trails. `export.start` returns an `exportId`, and `export.status` takes it and returns the state. This works on every surface and in every client today, and it uses the same handle rules, so moving to tasks later removes a trail and does not change the model.

For work that fits in one request, use [progress](../surfaces/mcp.md#progress) and [cancellation](../surfaces/mcp.md#cancellation).

## Where support stands

Checked on 2026-12-27.

- **SDK.** `@modelcontextprotocol/server` 2.4.0 has no task API, but it does not get in the way. In a small trial server, `server/discover` advertised the extension, `tools/call` returned a task, and custom handlers answered `tasks/get`, `tasks/update`, and `tasks/cancel`. The SDK also added an empty `content` list to the task result, which a real implementation has to deal with. `notifications/tasks` was not tried. Polling is the protocol's default, so a first version does not need it.
- **Hosts.** The [client matrix](https://modelcontextprotocol.io/extensions/client-matrix) lists no host application with task support, and one framework with partial support. The community maintains it, and it can lag: Claude Code's command line is reported to have tasks in public beta, which the matrix does not show and which was not tried here.

## When to build it

Build this when either one is true:

- A second major host ships support for tasks.
- An app built on Trails needs a trail over MCP that runs longer than one request.

Then settle three things first: the elicitation outcome, the runner on Bun and on Workers, and the name of the author's declaration.
