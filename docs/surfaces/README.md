---
description: Index of the surface docs, covering CLI, MCP, HTTP, RPC, library, typed client, terminal and Cloudflare hosting for the same trails.
---

# Surfaces

A [surface](../lexicon.md#surface) is a boundary where a caller reaches your trails. These pages show how one trail contract is rendered on each surface and what you can adjust there. The trail itself does not change.

For the idea behind aliases, input mappings and trailheads, read [Surface Accommodations](../concepts/surface-accommodations.md).

## Where to begin

Pick the surface your callers use. [CLI](cli.md), [MCP](mcp.md) and [HTTP](http.md) are the fullest guides. The package pages listed beside them go deeper into one import path.

## Pages

### Command line and terminal

- [CLI Surface](cli.md): control commands, flags, positional arguments, output modes and exit codes.
- [CLI command model](../../packages/cli/README.md): derive commands without choosing a CLI library, and add completions, presets and interactive input.
- [Commander adapter](../../adapters/commander/README.md): run a topo as a Commander program, with custom commands and text renderers.
- [Terminal interface](../../packages/tui/README.md): derive actions and a command palette from a topo, and write a renderer adapter.
- [Vercel TUI adapter](../../adapters/vercel-tui/README.md): render the terminal interface with Vercel Labs `tui`.

### Agents over MCP

- [MCP Surface](mcp.md): control tool names, annotations, progress and which trails are exposed.
- [MCP Over HTTP](mcp-http.md): serve the same MCP tools from a Web-standard fetch handler on Bun or Hono.
- [MCP package](../../packages/mcp/README.md): find the server options, request credentials and resource behavior of `@ontrails/mcp`.
- [Trailheads](surface-trailheads.md): group related trails into fewer MCP tools when a topo is dense.

### HTTP and RPC

- [HTTP Surface](http.md): learn how routes, verbs and status codes are derived, and accept webhooks.
- [HTTP package](../../packages/http/README.md): build routes and handle fetch requests without a web framework.
- [Hono adapter](../../adapters/hono/README.md): serve a topo over HTTP with Hono.
- [Vite adapter](../../adapters/vite/README.md): mount an HTTP surface in the Vite dev server.
- [RPC](../../packages/rpc/README.md): serve trails as JSON-RPC 2.0 methods over WebSocket, or over standard input and output.

### TypeScript callers

- [Library surface](../../packages/library/README.md): call trails as TypeScript functions and generate an importable package.
- [Typed clients](../../packages/client/README.md): generate a client from an app lock, call trails remotely, and detect contract drift.

### Cloudflare

- [Cloudflare adapter](../../adapters/cloudflare/README.md): host an app on Workers and find the subpath for KV, D1, R2, Queues or Cron Triggers.
- [Cloudflare bindings](cloudflare.md): bind portable KV, blob and queue resources to native Workers bindings.

To put an app on Workers from start to finish, follow [Ship on Cloudflare](../guides/ship-on-cloudflare.md).

### Design records

These two pages are maintainer records about trailheads. You do not need them to use one.

- [Trailhead Parity](surface-trailhead-parity.md): see why HTTP has no trailheads and why the CLI uses command groups.
- [Trailhead Field Notes](surface-trailhead-field-notes.md): read the early evidence from the Trails operator's own MCP surface.
