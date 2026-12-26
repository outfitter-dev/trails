# Example apps

Five complete Trails apps you can run, read and copy from. Each one shows a different part of the framework at work, and each README maps those capabilities to the files that use them.

## Pick an app

| If you want to see | Read | What the app does |
| --- | --- | --- |
| A normal app with stored data, or how to change a trail's input without breaking callers | [`packlist`](./packlist) | Keeps gear, packs and trip checklists |
| An HTTP API with webhooks, JWT permits and an OpenAPI file | [`junction`](./junction) | Receives, verifies, stores and forwards webhooks |
| One set of trails used as an import, a CLI and MCP tools | [`switchback`](./switchback) | Evaluates feature flags and explains each answer |
| A larger app built for agents first, with search and grouped MCP tools | [`stash`](./stash) | Stores snippets with revisions, forks and stars |
| Work that starts on a schedule, recovers from failures and records traces | [`lookout`](./lookout) | Monitors uptime and serves a status page |

`packlist` is the closest to an everyday application, so start there if none of these stands out. If you haven't built a trail yet, [Getting Started](../docs/start/getting-started.md) comes first.

## Run one

The apps use the packages in this repository, so clone the whole repository and install once from its root:

```bash
git clone https://github.com/outfitter-dev/trails.git
cd trails
bun install
cd examples/packlist
bun bin/packlist.ts seed demo
bun bin/packlist.ts gear ls
```

The last command prints the sample gear. Each app's README continues from there with its own quickstart.

`bun test` in an app's directory runs its tests offline. Every app replaces its database and network calls with mocks for tests.

## Look inside without reading the source

Each app commits a `trails.lock` that records its trails, schemas and examples. From an app's directory, ask the lock what the app contains, then ask about one trail:

```bash
bun ../../apps/trails/bin/trails.ts wayfind --overview
bun ../../apps/trails/bin/trails.ts wayfind gear.create --describe
```

## Copy one

To start your own app, run `trails create` rather than copying a directory: the examples depend on workspace packages and share this repository's tooling. Copy individual files when you want a pattern, such as the store in [`packlist/src/store.ts`](./packlist/src/store.ts) or the signature checks in [`junction/src/verify.ts`](./junction/src/verify.ts).

To change these apps or add another, read [Example Apps](../docs/contributing/example-apps.md).
