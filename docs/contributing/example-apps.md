# Example Apps

The five apps in [`examples/`](../../examples/README.md) do three jobs: they show adopters what Trails can do, give them code to copy, and exercise the framework on every change. This page holds the rules that keep them useful for all three.

## Every app

- Lives in `examples/<name>/` as its own `private: true` workspace and stays inside that directory. It is never published, and it is excluded from publish discovery, lockstep versioning and changeset requirements.
- Shows one main capability, offers at least two surfaces, and can be explained in one sentence to someone new to Trails.
- Passes `testAll(app)` with every resource mocked.
- Commits its `trails.lock`.
- Has no Warden errors and can be explored with `trails wayfind`.
- Uses current vocabulary only.
- Has between 13 trails (`switchback`) and 25 (`packlist`). `stash` is the deliberate exception in scope: it covers as much of the framework as it can.

Together the apps cover every primitive:

| App | Main capability |
| --- | --- |
| `packlist` | Entities, store, CRUD factory, versioning and store signals |
| `junction` | HTTP in depth: webhooks, permits and JWT, error taxonomy, OpenAPI |
| `switchback` | The library surface: one contract as an import, a command and a tool |
| `stash` | Breadth: revisions and forks, permits, search, trailheads, MCP first |
| `lookout` | Activation by cron, signals, detours, compose, observe and tracing |

## App READMEs

Open with a table that maps each framework capability to the file that uses it, so a reader who wants to see signals can go straight there. Follow it with a quickstart that runs exactly as written. An app is finished when someone can use it from start to finish, not when it compiles.

## Keep framework changes separate

A change to an example app must not also change `packages/*`, `adapters/*` or root configuration. When building an app turns up a framework bug or gap, file an issue, then work around it or fix it on a separate branch. App pull requests stay reviewable that way, and framework changes get their changesets.

`bun run wayfinder:dogfood` normally does not apply to a pull request that only changes examples; say so in the pull request. A framework fix on its own branch follows the usual rules, including that check when it changes framework surfaces.

## CI

Turbo runs `build`, `test`, `typecheck` and `lint` from each app's package scripts, and `bun run check` covers the checks that span the repository. An example app never needs a changeset, because the release check tracks only publishable `@ontrails/*` workspaces.

Root `trails.config.ts` lists each app under `workspace.apps`, and `bun trails warden` reads that list to choose the apps it checks. Adding an app to the list changes root configuration, so it goes on its own branch.
