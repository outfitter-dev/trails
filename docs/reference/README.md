---
description: Index of the exact contracts in Trails, covering package exports, operator commands, core, permits, testing and graph APIs, Warden and the topo store schema.
---

# Reference

Use these pages to look up an exact name, option, command or table. They assume you already know what you are looking for.

To learn how to do something, use the [guides](../guides/README.md). For the package behind one surface, use the [surfaces index](../surfaces/README.md).

## Where to begin

Search the [API Reference](api-reference.md) for an export. For a command, run `trails schema <command>` to see the flags your installed version accepts, or open the [Trails CLI](../../apps/trails/README.md) page.

## Pages

### Exports and commands

- [API Reference](api-reference.md): find every public export by import path. It owns the generated page for each published package.
- [Trails CLI](../../apps/trails/README.md): find the operator command for scaffolding, compiling, validating, reading or checking an app.

### Package contracts

- [Core](../../packages/core/README.md): find the trail primitives, execution options, `Result` helpers and error classes in `@ontrails/core`.
- [Permits package](../../packages/permits/README.md): find the auth adapters, permit fields, credential rules for network surfaces and CLI credential storage in `@ontrails/permits`.
- [Testing package](../../packages/testing/README.md): find the test helpers, surface harnesses and surface parity check in `@ontrails/testing`.
- [Warden package](../../packages/warden/README.md): run Warden from code or CI, set its scope and add your own rules.
- [Topography](../../packages/topography/README.md): build, compare and lock app graphs, and read a committed lock with Wayfinder.
- [Topo Store Reference](topo-store-reference.md): find the SQLite tables, query patterns and record types behind the topo store.

### Tooling packages

- [Adapter kit](../../packages/adapter-kit/README.md): learn which dependencies an adapter package must declare and how to check it.
- [Source](../../packages/source/README.md): use the TypeScript parsing, walking and editing helpers that Trails tooling shares.
