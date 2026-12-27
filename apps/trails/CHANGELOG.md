# trails

## 0.10.0

### Minor Changes

- [`d8278ef`](https://github.com/outfitter-dev/trails/commit/d8278effbcb6fd8e1f5c81af429050ca58ddba58): `trails add deploy cloudflare` sets an existing app up for `trails deploy`. It adds the config, Worker entry, test, packages, overlays, `deploy` script and `.gitignore` line that are missing, and keeps what the app already has. A Wrangler project is converted with `cf migrate` first. The MCP surface offers the same command as `trails_add_deploy`.

  `DeployScaffold` now names its config file and can describe how to convert a project made for an older tool. The Worker that `cloudflareScaffold` writes lists each trail that needs a permit in `exclude`, instead of serving only trails with `read` intent.
- [`64f7be2`](https://github.com/outfitter-dev/trails/commit/64f7be2095a2b12c82179743f2133657ef0327e6): `trails compile --dry-run` reports the lock hash and the snapshot it would save, and changes neither `trails.lock` nor the topo store. It still fails on a breaking change that needs `--force`. With `--force`, a breaking change is stamped with the time it was accepted, so the real compile reports a different hash.

  `trails compile` no longer writes `trails.lock` through a symbolic link that leaves the app root.
- [`11af50d`](https://github.com/outfitter-dev/trails/commit/11af50d411ac866761745c35c24801a54ef022bf): `trails create --deploy cloudflare` creates an app that `trails deploy` can ship. It adds a Worker entry, a `cloudflare.config.ts` that reads `trails.lock`, a test that runs the Worker in Miniflare, and a `deploy` script. Trails writes these files once, and then they are yours.

  `@ontrails/deploy` exports the `DeployScaffold` contract, and `@ontrails/cloudflare/scaffold` exports `cloudflareScaffold`.

  The `entity` starter calls the global `crypto.randomUUID()` instead of importing `node:crypto`, so it also runs in a Worker.
- [`70484f8`](https://github.com/outfitter-dev/trails/commit/70484f8a1e4125a67f895e3f833a52dbaf212885): Add `trails deploy check`, which compares an app with a deploy provider before anything ships. It stops on a stale `trails.lock`, reports what the provider cannot run, and compares the provider's last build with the lock. The Cloudflare check names each binding, cron, queue consumer or secret the built Worker is missing. A blocking finding exits with code 1, and the command never builds or deploys.

  `@ontrails/deploy` exports the `DeployProvider` contract that an adapter implements, and `resolveDeployProvider`. `@ontrails/cloudflare` exports `cloudflareDeployProvider`, and its overlays carry it.

  `createCloudflareOverlay(host, { bindings })` records the Cloudflare binding of a portable resource, such as `kv('sessions')`. `@ontrails/cloudflare` now needs a stable `cf` 1.x, not a prerelease.
- [`865aa9b`](https://github.com/outfitter-dev/trails/commit/865aa9bf2e9c3920937ba1aeea8570730f6f2d70): Add `trails deploy`, which checks an app, builds it with the deploy provider's own tool, checks that build, and ships it. For Cloudflare it runs `cf build` and then `cf deploy --prebuilt`. A stale `trails.lock` or a fact the provider cannot run stops it before the build, and a build that lost a binding, trigger or secret is not shipped. `--dry-run` prints the commands without running them. When `cf` is not installed, the result lists the commands to run next.

  A `DeployProvider` now has an `engine` that names the provider's tool and its commands.

  The stale-lock error from `trails validate` and `trails deploy check` now names the contracts and overlays that changed.
- [`c92ba58`](https://github.com/outfitter-dev/trails/commit/c92ba58c413bee10c3822824a37ed8188bf8bcd4): `trails diff`, `wayfind.diff` and `deriveTopoGraphDiff` now report changes to the overlays in a lock, such as the facts an adapter adds. Each changed namespace gets one entry with the new kind `overlay`. The entry names every fact that was added, removed or changed, with its old and new value.

  A new overlay is information. A removed or changed one is a warning, so `trails compile` does not stop on it. CLI aliases live in the `surfaces` overlay, so a removed alias now shows as a warning too.

  **Breaking:** The `kind` of a `DiffEntry` can now be `overlay`, so code that handles every kind needs a case for it.

  `trails validate` now also names a stale entry that shares its ID with another changed entry of a different kind.
- [`c3e1815`](https://github.com/outfitter-dev/trails/commit/c3e1815601c4869f61a8b4dad1e8fca82c3fad09): Refuse `--dry-run` on commands that would have written anyway, such as `trails compile` and `trails add trail`. `trails run` and `trails run example` now pass a dry run to the trail they run, and `trails regrade --dry-run` never applies or records a plan, even with `--apply`.
- [`2e81d7d`](https://github.com/outfitter-dev/trails/commit/2e81d7dd9f387f7151161cf0b55bb36cba17e8e4): Ask for a dry run on every surface. HTTP takes a `dryRun=true` query parameter and answers with an `x-trails-dry-run: true` header. MCP takes a `dryRun` argument and answers with `_meta['ontrails/dryRun']`. The library takes `{ dryRun: true }` as a second argument, which generated packages accept too. The typed client takes `{ dryRun: true }` as a call option, and remote commands show `--dry-run`. OpenAPI and MCP tool schemas list the option only on trails that write or destroy and support dry run. Asked for anywhere else, it is refused instead of ignored.

  Regenerate typed clients and library packages to use the option. The client checks the generated contract before sending, and returns an error saying the write may have happened when the server does not confirm the dry run. `fetchTransport` supports it, and `webSocketTransport` refuses it for now. `@ontrails/http/protocol` exports the parameter and header names for callers that must not load the server. `@ontrails/core` exports `trailDeclaresInputField`, which tells a surface whether the selected trail version has an input field of a given name.

  Breaking: HTTP and MCP read `dryRun` themselves. An HTTP request whose `dryRun` query parameter is not exactly `true` or `false`, or an MCP call whose `dryRun` argument is not a boolean, now fails. A trail whose own input has a `dryRun` field, on the object or any union branch, keeps it over MCP, and over HTTP when it reads input from the query. A call that selects an older version follows that version's input, on the CLI too. An MCP trailhead takes `dryRun` inside `input` and refuses it beside it.
- [`5001f45`](https://github.com/outfitter-dev/trails/commit/5001f4538944da30a179a7255e55a36896b21721): Name the file, field or ID at fault in command errors that used to be vague, wrong or hidden behind `Internal error`.

  - `trails run peak.show '{"id":"rainier"}'` passes `id` to `peak.show`. When a payload field named `app`, `module`, `rootDir` or `input` could belong to either trail, the command stops and shows the `{"input":{…}}` form. Hosts can do the same for their own commands with the new `adaptStructuredInput` option of `deriveCliCommands()` and `createProgram()`.
  - `Topo validation failed with 2 issue(s)` and `Established topo validation failed with 1 draft issue(s)` now list the issues in the message. Code that compares the whole message must change; `getTopoDiagnostics()` is unaffected.
  - A missing `--input` file, a malformed `launchCredentials.permit` and a `trails.lock` with Git conflict markers are reported as a `ValidationError` that says what to do next. `launchCredentials.permit` may omit `actors`, as `--permit` can.
  - Unreadable or unsupported saved graphs fail `wayfind` queries and `trails diff` with `ValidationError` (exit code 1) instead of `DerivationError` or `InternalError` (exit code 8), so the message reaches the caller.
  - `trails draft promote` returns `NotFoundError` with the draft IDs that exist when `--from-id` matches none.
  - Validation details name the field and no longer repeat the error message, and `--quiet` help describes what the flag does on every command.
- [`151eab0`](https://github.com/outfitter-dev/trails/commit/151eab0f88024ab5e6408fc9b66faffbedba8f1f): The commands you run first in a new project explain themselves.

  - `trails create`, `trails add surface` and `trails wayfind --overview` print readable text by default. Add `--json` to get the JSON they printed before.
  - `trails add surface` tells you to run `bun install` and how to start the new surface. Its JSON output gains `guidance`.
  - `--help` marks the flags a command requires. This applies to every CLI built with `@ontrails/commander`.
  - When an app module opens its CLI as soon as it is imported, `trails warden` reports it and `trails survey` and other commands that load the app say what to move. They used to fail with `unknown command 'warden'`. `@ontrails/warden` exports the check as `assertAppModuleOpensNoCli`.
- [`401235a`](https://github.com/outfitter-dev/trails/commit/401235a312d4a7fa97732b9b430bc3172614bc51): Change local state through a `local.state` resource. `trails topo pin` gains `--dry-run`, and a dry run of `trails topo unpin`, `trails dev clean` or `trails dev reset` works on an in-memory copy of `trails.db`.

  **Breaking:** `topo.unpin`, `dev.clean` and `dev.reset` no longer take `dryRun` as an input, and no longer preview by default. Pass `--yes` to perform the action or `--dry-run` to preview it. With neither, the command stops with an error that names both. Before, `--yes` alone still only previewed, so a script needed `--no-dry-run --yes`, which still performs the action. A call from code that still passes `dryRun` in its input is refused. MCP callers keep a `dryRun` argument. In a dry run, `topo.unpin` now reports `removed: true` when it would remove a pin.

  `@ontrails/topography/backend-support` exports `pinStoredTopoSnapshot` and `unpinStoredTopoSnapshot`, which take an open database.
- [`f4d5128`](https://github.com/outfitter-dev/trails/commit/f4d51282162a259f40bb5021e95f64cb9fe53de1): MCP servers can serve graph facts by address. `mcpResources.graph` now takes `{ kinds, trail, input }` and offers `trails://<kind>/<id>`, with `?view=contract` and `?include=…`, plus `trails://graph/overview`. Each read runs the trail you name, which must be one of the server's own read tools, so it has the same permit, layers and output as the tool. `resources/templates/list` advertises the kinds.

  The operator server uses this for every Wayfinder kind and reads the saved `trails.lock` of the project it runs in. `trails wayfind --kind <kind> <id>` now accepts an ID with a slash, such as `@acme/db`, instead of taking it for a file path.

  Breaking:

  - `mcpResources.examples` and `graph: true` are gone, and so are the `trails://examples/<trailId>` resources, which were on by default. A trail's examples are in its tool's `_meta["ontrails/examples"]`. A trailhead tool now carries the examples of its member trails there too. Remove `examples` from your options. To keep addressable trail facts, name a trail that reads them.
  - `trails://trail/<trailId>` on the operator server describes trails of your project instead of the operator's own trails.
  - `buildMcpResources(graph, tools, config)` is now `buildMcpResources(tools, config)`, and its result has `templates`.
  - `MCP_EXAMPLES_RESOURCE_PREFIX` and `MCP_TRAIL_RESOURCE_PREFIX` are gone. `MCP_GRAPH_OVERVIEW_RESOURCE_URI` is new.
- [`1202567`](https://github.com/outfitter-dev/trails/commit/120256783c2e7acebc3de5f9b842fc4819ace368): The operator MCP server now has a `trails_wayfind_navigate` tool. It runs the same trail as `trails wayfind`, so one call can pick a target or population, choose a view, name a `kind` when an ID is ambiguous, and attach `include` facts. The existing `trails_wayfind_*` tools are unchanged. Source file outlines stay on the CLI, and the tool refuses them.
- [`1b1636b`](https://github.com/outfitter-dev/trails/commit/1b1636bc0b238c63af41008881b26369801a7808): `trails create` now returns `nextCommands`, the commands that turn the new app into a running or deployed one: install, compile and, with `--deploy`, sign in and deploy. Each command in `nextCommands`, including those that `trails deploy` and `trails add deploy` return, now also says which directory to run it in (`cwd`) and whether a person has to do it or agree to it first (`needsPerson`). The commands no longer carry their own `--cwd` flag.

  In an interactive terminal, `trails create` and `trails add deploy` offer to run those commands one at a time, and stop at the first one you decline. Without a terminal, in CI, with JSON or quiet output, and over MCP, they only return the list.
- [`151eab0`](https://github.com/outfitter-dev/trails/commit/151eab0f88024ab5e6408fc9b66faffbedba8f1f): **Breaking:** `trails wayfind --overview` and the `wayfind.overview` trail no longer return `counts.surfaces`. The lock does not record which surfaces an app's entry files open, so the count was 0 for most apps that had some. `counts.trailheads` is unchanged, and `wayfind.surfaces` still lists the surfaces the lock does record.
- [`10c7787`](https://github.com/outfitter-dev/trails/commit/10c778700baf4b7aaade2c8fad15c86185969a31): Support `--dry-run` on `trails add trail`, `trails add resource`, and `trails add signal`. Each one checks its paths and returns the files it would create, without writing them. The three commands now write through one resource that stages every file, commits them together, and puts back what it changed when a write fails. A failed command also removes directories it made. Links to directories inside the app are now followed instead of refused; links that leave it are still refused.
- [`835feac`](https://github.com/outfitter-dev/trails/commit/835feac98cb0c77ef6e12b87d285eac2e2e76271): Write every scaffold and lifecycle command through the project files resource. `trails add surface`, `trails create versions`, and `trails deprecate` gain `--dry-run`. `trails create --dry-run` now runs its surface and verification steps against the staged project, so it reports problems a real run would hit. Each command commits its files together, or none of them.

  **Breaking:** `create.adapter` and `draft.promote` no longer take `dryRun` as an input. The CLI flag is unchanged. A call from code that still passes `dryRun` in its input is refused instead of writing. MCP callers keep a `dryRun` argument. In code, pass `{ dryRun: true }` to `executeTrail` or `ctx.compose`. A `create.adapter` dry run now lists the planned paths in `created`, like the other add commands.
- [`00ca80a`](https://github.com/outfitter-dev/trails/commit/00ca80a4f0b338b20ac1d21d3d34743907fac11e): **Breaking:** `verifyTrailsCliArchive()` in `@ontrails/trails/release` now returns a promise. Add `await` to each call, or a failed check goes unnoticed.

  Release checks read and extract archives with Bun instead of the system `tar`. They refuse an archive with links or with paths outside its root.
- [`3de8829`](https://github.com/outfitter-dev/trails/commit/3de88294888420621c0639b013264ba4c3e70522): Breaking: `trails release check` now counts deleted files, both paths of a moved file, and files with non-ASCII names when it derives changed files from Git. A branch that only deletes package source needs release intent like any other package change, so a check that passed before can fail. Add a changeset for the package, or pass `--release-none` and record the reason in the pull request when nothing user-visible ships. If your workflow writes the `--changed-files` list from the GitHub API, include `previous_filename` for moved files. The release pack check uses the same file list.
- [`0d6c06d`](https://github.com/outfitter-dev/trails/commit/0d6c06d8969a941c7826d8dfa3f8afd4963d084f): Breaking for projects with their own release rules: `trails release check` now reads each rule's `intent`. `release:none` satisfies a package-content or public-trail-contract rule only when every enabled error rule for that fact lists `no-release-override`. A rule that lists only `changeset` used to pass with the label and now asks for a changeset; the error says the label did not count. The default rules list both sources, so the default behaviour is unchanged.
- [`9d5d89c`](https://github.com/outfitter-dev/trails/commit/9d5d89c8e03554531b35dc095fbf4960135420e5): `trails release smoke --check packed-artifacts` now also creates an app from the packed packages and runs its CLI, typecheck, tests and Warden. The new `published-app` check does the same with the version published on npm; run it after a release. `all` does not include it. Both results list the package source, the version and the commands that passed.
- [`a7bed06`](https://github.com/outfitter-dev/trails/commit/a7bed0649f6f748f25e5cd6027cd95da179ab784): Breaking: `trails compile` stops on contract changes it used to accept, because `deriveTopoGraphDiff` now compares schemas at every depth instead of one level. The compile error now lists the breaking changes. Read them, then either revert the change or keep it and run `trails compile --force` to record it. Update any code that matches on detail text, because some lines read differently.

  A change inside a nested object, array item, or union member is now reported: narrowing an input or widening an output is breaking, and the reverse is informational. Entity schemas and signal payloads are breaking in both directions. An output field with a default counts as always present, because validation fills it in. A changed default is a warning, and a schema keyword the diff does not model is breaking.

  A saved schema states no type for a value it cannot describe, such as a date, a record, or a tuple. A change between such a field and a typed one stays breaking in both directions, as it was at the first level. A change from one such type to another, including a record's value type, leaves the saved graph unchanged and is still not reported. The saved graph also holds no string lengths, numeric bounds, patterns, or strictness of objects, so a change to one of those is not reported either.

  The diff also reports a public trail made internal as breaking, a layer attached, detached, or moved to another scope as a warning, and a change to a layer's input schema by the same rules as trail input. Entries are matched by kind and id, so a removed trail is reported even when another kind of entry takes its id. A field named like a built-in object member, such as `constructor`, is compared as its own schema and reported as removed when it goes. Adding one stays breaking, even when optional, because an object without the field stops validating; the detail now says so instead of reporting a type change.

  Detail wording changes: a field that gains `null` is reported as `union member added: null`, signal payload details start with `Payload` instead of `Input`, a schema declared where none was saved is `schema declared`, and a removed schema is `schema removed`. `deriveSchemaDiffDetailSeverity` returns the severity of one schema detail line, and `deriveTopoGraphBreakingChanges` lists the changes that are breaking on their own, without the harmless ones to the same entry.

  A lock compiled with `--force` before this release keeps its old wording. If `trails resolve` meets such a change while merging locks, it does not recognize the earlier approval and asks for `--force` once more.
- [`189d7c5`](https://github.com/outfitter-dev/trails/commit/189d7c57ddfaaab6fecc05e42ebc8cfe9601e3c8): `trails warden --fix --dry-run` reports the fixes it would apply without changing a source file. It lists each one with its file and line, and checks drift against the unchanged source. A fixing run now writes every patched file together, after the saved app evidence passes its check, and writes nothing if one of those files was saved while it ran.

  `trails regrade plan` and `trails regrade adjust` write the plan as one change that is undone on failure, and refuse a plan path that leaves the workspace root.

  `runWarden`, `runWardenCommand` and `applySafeFixesToFiles` accept `writeSource`, which receives each patched file with its original source so a caller can stage the edits instead of having Warden write them. `runWarden` and `runWardenCommand` accept `previewFixes`, which reports the fixes under `fixes.proposed` and writes nothing. `applySafeFixesToFiles` accepts `preview` for the same purpose.
- [`ea87ec5`](https://github.com/outfitter-dev/trails/commit/ea87ec5a1dfe13e6c38c4650be28ebcbf136e990): Make Warden fail when it had nothing to check, and report what it missed.

  **Breaking:** `trails warden`, the `warden` command and `runWardenCommand` now fail when they find no app or when a checked app has no `trails.lock`. Both used to pass, and the missing lock passed with `--ci` too. Compile the app with `trails compile` and commit its `trails.lock`. For a package that holds trails but no app, run Warden with `--depth project`. `--pre-push`, which stops at that depth, is unchanged. `--adapter-check` without `--depth` only warns about a missing app.

  `fires-declarations` reports `ctx.fire(signal)` when the signal is imported and the trail does not declare it. Add the signal to the trail's `fires` array.

  `implementation-returns-result` no longer reports a result taken out of a batch, as in `const [first] = await ctx.compose([...])`.

  A topo that fails validation is reported once, under `topo-load`, with each issue. It used to appear as one error for every topo rule.

  `Docs:` lines link to the Trails repository instead of naming a path that an app does not have. A link's `url` is now used before its `path` when a report prints both.

### Patch Changes

- [`3de8829`](https://github.com/outfitter-dev/trails/commit/3de88294888420621c0639b013264ba4c3e70522): `trails add trail` writes source that loads for every ID it accepts. An ID that is a reserved word, such as `delete`, exports `deleteTrail`. An ID whose file would be a test or declaration file, such as `_draft.test`, is refused, as `add signal` and `add resource` already do.
- [`366a428`](https://github.com/outfitter-dev/trails/commit/366a42845eb31731be55f4b7e77264e654f19a5d): `trails create --deploy cloudflare` and `trails add deploy cloudflare` now also ignore `.wrangler/`, where `cf dev` keeps its local state, and `.dev.vars*` and `.env*`, where it reads local secrets. `.dev.vars.example` and `.env.example` stay tracked. Run `trails add deploy cloudflare` again to add the lines to an existing app.

  The Cloudflare docs have a new guide, Ship on Cloudflare, that takes an app from setup to a checked deploy.
- [`4c80a0b`](https://github.com/outfitter-dev/trails/commit/4c80a0b3598fd77f79421cabf09121e95d012d7b): `trails compile` no longer suggests adding a version entry as a way past a breaking change, because the compile was still refused afterwards. The message now names the two steps that work, reverting the change or rerunning with `--force`. When a trail changed only its input or output, it also says why a version entry is not enough: a caller that names no version gets the new contract.
- [`3de8829`](https://github.com/outfitter-dev/trails/commit/3de88294888420621c0639b013264ba4c3e70522): `trails create` with a new directory inside a configured app now scaffolds the project there. Commands run from that project act on it, not on the surrounding app, and `trails create` says so. Before, `trails compile` there wrote the surrounding app's lock. Pass `--app <id>` to act on the surrounding app. Inside a workspace but outside every configured app, it names the workspace and the ways forward, whether or not the directory exists yet. The `warden` binary follows the same rule, which `findNestedTrailsProjectRoot()` from `@ontrails/config/workspace` exposes.
- [`c2180df`](https://github.com/outfitter-dev/trails/commit/c2180dfd9f094de19de3a926b94b3aed50ba8240): Add `@ontrails/deploy`, which records what an app needs from any deploy provider in `trails.lock`. Export `deployOverlay`, or `createDeployOverlay(host)` for an app that serves MCP or static assets, in `trailsOverlays`. `trails compile` then writes resources by role, triggers, host shape and secret names to `overlays.deploy`.

  Cloudflare native resources and the Drizzle and JSON file stores now carry a `role` field that this overlay reads. `createCloudflareOverlay(host, { secrets })` accepts the secret names of a resource whose config schema cannot be read, such as `authResource`; before, such an app could not compile the overlay.

  `overlays["deploy.cloudflare"]` now includes the resources a webhook source declares for `verify`, and what those and other declared resources depend on, which it left out before. An app that calls `registerEnvBinding` on its own resource can set the `role` field to have the binding rendered; the `cloudflare.service` metadata still works. The other facts do not change; run `trails compile` after upgrading.
- [`7a088dd`](https://github.com/outfitter-dev/trails/commit/7a088dd2ba7d96f06271b032a61e326b23dff62c): Add doc comments to the exports of `@ontrails/trails` and `@ontrails/source` that had none, so editors and the API reference describe them.
- [`a7bed06`](https://github.com/outfitter-dev/trails/commit/a7bed0649f6f748f25e5cd6027cd95da179ab784): `trails diff --against trails.lock` reads the lock file. A target file that holds no TopoGraph, including a damaged `trails.lock` or `.json` file, returns a validation error that names the accepted targets.
- [`1cff09f`](https://github.com/outfitter-dev/trails/commit/1cff09f1a6bec521b3cf5e6146559084dabed5d1): Rate union changes in `trails diff` by what the whole union accepts, and reject a damaged saved graph with a clear error.

  A `boolean` restated as `true | false` is no longer breaking. Neither is a new array member whose items another array member already accepts. The same holds for one member that replaces several and accepts all they did. A default on a union member that another member already covers, or on a field inside it, is now reported when it is added, changed or removed.

  `trails diff` returns a validation error when the committed `trails.lock` is damaged, also with no target or with `--against saved`. A `.json` or `topo.lock` target is checked against the full TopoGraph schema, so a file with malformed entries is refused with the entry named instead of failing with a `TypeError`. `@ontrails/topography` exports that schema as `topoGraphSchema`.
- [`db8e5d6`](https://github.com/outfitter-dev/trails/commit/db8e5d6d9b7e2958442881c9300968520e614b40): Package READMEs and Warden rule guidance point at the current documentation pages, such as `docs/guides/testing.md` and `docs/concepts/architecture.md`.
- [`84ab2b2`](https://github.com/outfitter-dev/trails/commit/84ab2b2808addab2d312d792a12add7c40fedbd2): Correct the package READMEs against the code: examples that no longer compiled, commands missing their required permit, and stale lists of options, exports and dependencies. New apps from `trails create` now name RPC as a surface that ships, and show the full `trails add trail` command instead of a script that only printed help.
- [`4408ec0`](https://github.com/outfitter-dev/trails/commit/4408ec0712cf26108919bdf2a8cc91700856d3d2): `trails draft promote` refuses to put a `.ts` and a `.tsx` file with the same name side by side, for example `view.tsx` beside an existing `view.ts`. An import of `./view.js` could then mean the other file. The error names both files, and nothing is written.
- [`3de8829`](https://github.com/outfitter-dev/trails/commit/3de88294888420621c0639b013264ba4c3e70522): `trails draft promote` updates relative imports of a renamed file in `.ts` and `.tsx` files, whichever of these extensions they use: `.js`, `.ts`, `.jsx`, `.tsx`, or none. It leaves `node_modules`, `dist`, and `.git` directories alone at any depth, and accepts only an established ID for `--to-id`: segments of letters, digits, `_`, or `-`, joined by `.`, `/`, or `:`. Promotion, `trails revise`, and `trails deprecate` stop before writing when a file they must edit is not valid UTF-8, and keep a byte order mark.

  `@ontrails/source` exports `decodeSourceText`, which returns null for bytes that are not valid UTF-8.
- [`9ebfa94`](https://github.com/outfitter-dev/trails/commit/9ebfa9439b2e587452e8502d191d3b845a41fde8): A new app made with `trails create --starter entity` passes `trails warden` without a warning. `entity.add` now fires the starter's signal, renamed from `entity.updated` to `entity.added`, and a small internal trail logs each one. The in-memory store numbers new entities, so the `entity.add` example states its whole result and `testSurfaceParity` passes on the CLI, HTTP and MCP. Existing apps are not affected.
- [`e8e42af`](https://github.com/outfitter-dev/trails/commit/e8e42afd567a1405a045ba6ba8b08a726d456a2f): `trails create` and `trails add surface` are over a second faster. They no longer load TypeScript's library and `@types` files to check whether a project allows top-level `await`.
- [`2aae752`](https://github.com/outfitter-dev/trails/commit/2aae752545808279da37cb7c3a957296b6fdf7ca): `trails run <id>` and `trails run <id> '{}'` now run a trail whose input has no required fields, and name the missing fields of one that has some. An HTTP surface without a permit resolver names each protected trail once, and no longer refuses to start because of a protected trail that only a schedule, a signal or a queue runs.
- [`1edb2b1`](https://github.com/outfitter-dev/trails/commit/1edb2b1a19591c07b6c94bb12db7c380ae4607b5): The `AGENTS.md` that `trails create` writes now says that Warden fails until the app has a `trails.lock`, and where to find the command that writes it.
- [`3b7e7fc`](https://github.com/outfitter-dev/trails/commit/3b7e7fc6b965a03ebeef3f1a637a09b27b4e3de8): New apps from `trails create` pin Oxlint 1.93.0. The other packages change only in formatting and in code that the newer lint rules asked to tidy, with no change in behavior.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.
- [`4ecd034`](https://github.com/outfitter-dev/trails/commit/4ecd034e60264d574d616b616537addab1a150aa): The helper that settles a planned project path when adding verification has a clearer internal name. Nothing a caller sees changes.
- [`3de8829`](https://github.com/outfitter-dev/trails/commit/3de88294888420621c0639b013264ba4c3e70522): `trails regrade apply` in a directory without a Git commit now reports a validation error that names the missing commit, instead of an internal error. It still leaves the source untouched.
- [`98bc4b1`](https://github.com/outfitter-dev/trails/commit/98bc4b116f59f5d2d01f1a69ddb778fefd5fcbd5): Say how to refresh a stale Regrade plan, stop printing two periods before the structured input hint, and find names whose uppercase spelling does not lowercase back, such as `straße` in `STRASSE_LIMIT`.
- [`0d6c06d`](https://github.com/outfitter-dev/trails/commit/0d6c06d8969a941c7826d8dfa3f8afd4963d084f): The release policy command appends its step outputs to the `GITHUB_OUTPUT` file. It replaced the file, which dropped any output the same workflow step had written before it ran.
- [`752fce5`](https://github.com/outfitter-dev/trails/commit/752fce57ef8bcecc9ea1f97be95d95283436dbe1): `trails revise` stops when the trail's schemas changed since the last compile. It copies the schemas in the source into the entry for the old version, so running it after an edit used to save the new contract as the old one. The error lists the changes and says what to do.
- [`3ab734a`](https://github.com/outfitter-dev/trails/commit/3ab734aad72e51c14c096860ac0e452535d9b5d8): Let `trails create` be rerun in an app that an earlier release made.

  The scaffold now writes Oxlint 1.93.0, and every release through 0.9.0 wrote 1.62.0. A rerun would have refused such an app with `Cannot reconcile the existing app package.json`. It now upgrades the version, as it already did for `@ontrails/*`, `@types/bun` and `@types/node`. A version that no earlier scaffold wrote is still refused, because the author chose it.
- [`22266c7`](https://github.com/outfitter-dev/trails/commit/22266c79b00914459a40d327145ecf0ef96328f9): Package READMEs link to the surface guides for naming, flags, output and resource rules instead of repeating them. The permits README now holds the rules for credentials on network surfaces, and the CLI examples that build commands by hand pass `onResult`, so they print output and exit with the right code.
- [`4de9a7e`](https://github.com/outfitter-dev/trails/commit/4de9a7ea9a03539f1634ec58c2d1886c1693fc81): Remove temporary directories that were left behind. The JSON file store's mock now deletes its directory when seeding fails, and updating the release pull request body deletes the directory it writes the body to.
- [`a7bed06`](https://github.com/outfitter-dev/trails/commit/a7bed0649f6f748f25e5cd6027cd95da179ab784): `trails topo pin` records the app's overlays and source fingerprint, as `trails compile` does, so Wayfinder still reports a compiled app as aligned after a pin.

  `trails diff` includes the app's overlays in the current topo, so a diff right after `trails compile` no longer reports overlay trailheads as removed.

  A pin written by an earlier version holds no overlays. `trails diff --against` such a pin lists the app's overlay trailheads as added until the pin is taken again.
- [`c478410`](https://github.com/outfitter-dev/trails/commit/c478410b1e6d0b61dc0fa82c2a1a2fa554b93c8a): Remove internal re-exports that nothing used. The public entry points export the same names as before.
- [`3de8829`](https://github.com/outfitter-dev/trails/commit/3de88294888420621c0639b013264ba4c3e70522): `trails revise` and `trails deprecate` edit trail source by its syntax tree. They add the comma when the last property has none, mark the named version when its entry is on one line, and read past quotes and braces in comments. They also edit a config written with `as const` or `satisfies`. `trails revise` refuses a config whose `version` or `versions` comes from a spread or a computed key. An edit that would not parse is refused and the file stays unchanged.
- [`14f3262`](https://github.com/outfitter-dev/trails/commit/14f326258b1f6a3abd73e5e8436bf9306b606976): Breaking: Warden now reads implementations passed by name. `implementation: run` and shorthand `implementation` get the same checks as an inline function when the function is in the same file, so a trail that was skipped before can report new errors. Fix each one as you would for an inline function. If `implementation-returns-result` reports a return whose type Warden cannot trace, such as the result of an unannotated helper, annotate the implementation, the helper, or the local value with `Result<...>`. When the function is imported, its declarations are no longer called unused. `findImplementationBodies` takes the file's AST as an optional second argument to resolve a trail config.
- [`37b54c0`](https://github.com/outfitter-dev/trails/commit/37b54c094c8c1603a30739584867f844f4c3f790): Hold back every safe fix when a configured app's saved lock is invalid.

  `runWarden` now checks the locks of the workspace apps it governs before it applies a fix, so `warden --fix` and any direct `runWarden` or `runWardenCommand` caller leaves the source alone when a `trails.lock` cannot be read, fails its own hash or summary, or belongs to another app. Before, only the `trails warden` command checked. The report fails, and `fixes.withheldReason` names the app and the problem. A missing or stale lock does not hold fixes back, and neither does a run that reads no locks, such as `--lock skip` or `--depth source`.

## 0.9.0

### Minor Changes

- [`1182d05`](https://github.com/outfitter-dev/trails/commit/1182d05fa015adc1775b490059ed58632695d447): Scaffold a managed terminal UI with `trails add surface tui` or `trails create --surfaces tui`. Select an installed adapter with `--adapter` when adding a TUI. Each scaffoldable adapter declares its managed `TuiStarter` export in `trails.adapter.scaffold`. Explicit positional CLI arguments now accept string enums.

  Use `surfaceOverlay` to set labels, grouping, shortcut hints, view placement and palette visibility. The adapter forwards those bindings and Warden checks their targets.
- [`1d61f3e`](https://github.com/outfitter-dev/trails/commit/1d61f3ec2372f64824956daf5768c0a9b68749b6): Generate a typed client from a committed app lock with `trails client generate`. Use the same contract for HTTP and WebSocket calls, compare manifests before sending, and handle typed errors and cancellation. Share request field naming and route derivation with the serving surfaces.

### Patch Changes

- [`5822158`](https://github.com/outfitter-dev/trails/commit/5822158282248557c4144a9904d0564d7481d411): Keep short objects and arrays on one line in v5 `trails.lock` files. Large branches retain indentation. Both `trails compile` and `trails resolve` use `serializeTrailsLock` for the same canonical bytes. Regenerating an existing lock changes whitespace without changing its parsed contract or hash.
- [`9e5da03`](https://github.com/outfitter-dev/trails/commit/9e5da03fc6ab9a966f28e1562651b1f05e82d9ef): Opt into interactive required-field prompts with `resolveInputWithClack` from `@ontrails/cli/clack` and the optional `@clack/prompts` peer. Mark string fields as write-only to mask terminal entry. The Trails CLI now uses the shared resolver.

  With a resolver configured, `--no-input` disables prompts independently of `--input`. Supply any schema field named `noInput` through structured input. Missing values in non-interactive or machine-output modes produce a validation error.
- [`fc4f0d9`](https://github.com/outfitter-dev/trails/commit/fc4f0d9b9d33352e973064d8f616ef67f8204b9b): Use the standard trace, token and watch presets with Commander. Trace capture is scoped to each invocation and preserves host sinks. A registered auth resource verifies bearer tokens by default. The watch callback controls when to execute the parsed command again.

  Progress goes to stderr in text mode. JSON traces now use the CLI's public error rendering and failure exit codes. In the Trails CLI, pass a trail ID to `run`, `run example` or `run examples` when using `--watch`.

  Trace records use runtime-safe IDs on Node and Bun, recovered runs remain in JSON traces, cancelled prompts stop watch startup, and traced Warden failures preserve their failing process status.
- [`662e963`](https://github.com/outfitter-dev/trails/commit/662e963c8b8959fc7135211ca8057b90d2f2b675): Enable `schema: true` and `completions: true` independently in Commander. Use `deriveCliCompletions` from `@ontrails/cli` to render Bash, Zsh and Fish scripts and suggest command paths, aliases, flags and choices in other adapters.

  The Trails CLI now uses the shared schema command and shell installer. An explicit `completions install --shell` takes precedence over the login shell.
- [`29f309d`](https://github.com/outfitter-dev/trails/commit/29f309d95877db873c54b2191818e24987010695): Add XDG user-scoped private config resolution and atomic owner-only writes. Moving workspace inspection out of the runtime entrypoint is a **breaking change**. Import `readTrailsProjectIdentity` from `@ontrails/config/workspace` instead of `@ontrails/config` and install the `@ontrails/source` peer at the same Trails version. Runtime config users can omit that peer.

## 0.8.0

### Patch Changes

- [`9e041da`](https://github.com/outfitter-dev/trails/commit/9e041da206c6f80c256a49293b5d4a4baa50cc01): Export `Overlay`, `isOverlay`, and `resolveTrailsOverlays` from `@ontrails/core` so runtime CLI and MCP entrypoints can resolve `trailsOverlays` without pulling `@ontrails/adapter-kit`, `@ontrails/source`, or `oxc-parser` native bindings into runtime dependency graphs. Keep deprecated re-exports in `@ontrails/adapter-kit` and update `add.surface` scaffolds and internal loaders to import from `@ontrails/core`.
- [`58ce7b5`](https://github.com/outfitter-dev/trails/commit/58ce7b5e9b25d05b73b858f0bafca613685c70f7): Expose public `--kind` disambiguation on `trails wayfind`, align ambiguity and `--versions` coaching with accepted CLI grammar across schema, help, completions, and runtime, and document `--include versions` alongside `<trail-id>@<version>` lookup.
- [`88185a6`](https://github.com/outfitter-dev/trails/commit/88185a64b0e2f56216840f350e8968013b536290): Honor `--dry-run` (`ctx.dryRun`) in `trails revise` so preview runs return planned operations without rewriting authored trail source files.
- [`8ae04f0`](https://github.com/outfitter-dev/trails/commit/8ae04f049edbcf0c323a37f4415ead58366891b1): Expose per-trail challenge scopes from `trails.lock` `permit` facts through Wayfinder (`wayfind.contract`, `wayfind.describe`, `wayfind.trails`, and derived per-surface `scopesSupported` on `wayfind.surfaces`), deduplicate canonical `permit.scopes` during lock derivation and diffing, and export `deriveTrailChallengeScopes` and `deriveTopoGraphScopesSupported` helpers.
- [`1528875`](https://github.com/outfitter-dev/trails/commit/1528875e77a105e5207ed05b2fa95f37f3b16ca8): Fix shared SemVer precedence comparisons for ASCII prerelease identifiers and build metadata.

## 0.7.0

### Patch Changes

- [`eeee154`](https://github.com/outfitter-dev/trails/commit/eeee154362b2c46700704fcfd457b728a91ae7b9): Contribute a canonical `auth.login` trail from static app auth configuration, with an injectable local interaction port and safe receipt output. Carry explicit `allowedSurfaces` availability through shared derivation and stored facts so CLI-only trails stay unavailable through HTTP, MCP, RPC and library exports, including expanded app bindings. Preserve historical `surfaces` hints and make survey, parity and governance readers honor effective availability.

  Resolve CLI aliases against the same available trails in runtime and stored facts. Cloudflare Worker resource selection respects HTTP and MCP availability while retaining resources reached through composition.

## 0.6.0

### Patch Changes

- [`eccf97b`](https://github.com/outfitter-dev/trails/commit/eccf97b57f41c51736eef6f46601e6047a38065b): Allow up to twenty minutes for npm package metadata and dist-tags to converge during post-publish verification. The check continues to require consumer-visible package evidence and the expected dist-tag for every package.

## 0.5.0

No changes in this release.

## 0.4.1

No changes in this release.

## 0.4.0

### Minor Changes

- [`9b11db9`](https://github.com/outfitter-dev/trails/commit/9b11db98e78edc91f370a611f5676090ea5a924f): Add the CLI command `trails add resource <id>` to generate an editable in-memory resource with config-driven creation, lifecycle cleanup, health reporting, and isolated mocks, plus runnable tests. Preserve existing output files and leave topo wiring explicit.

  `trails add trail <id>` also rejects existing scaffold destinations before writing instead of overwriting them.
- [`3292c14`](https://github.com/outfitter-dev/trails/commit/3292c147315c0417979bbb95cd40106e87b58b5f): Add the CLI command `trails add signal <id>` to generate a typed declaration and payload tests without inventing producer provenance. Share the resource scaffold's private, bounded file-creation helper and keep producer/consumer wiring explicit.

### Patch Changes

- [`832fac0`](https://github.com/outfitter-dev/trails/commit/832fac0d0ceca14b87f014d3efec9e5521e55e20): Include the evaluated app's `executedAppId` in one-app topo-aware Warden results and CLI JSON, including successful runs without diagnostics. Omit this singular field for source-only and workspace-wide observations. Warden's shared command reports the canonical evaluated topo ID separately from diagnostic labels such as a legacy module path.
- [`6c61905`](https://github.com/outfitter-dev/trails/commit/6c61905be8e1872ef930ac3e4568d7a468579303): Refresh the Trails operator's saved graph to retain authored trail metadata for graph navigation and governance.

## 0.3.0

### Minor Changes

- [`f7b57a1`](https://github.com/outfitter-dev/trails/commit/f7b57a1e741355ed29684f1d9931d40d50206ea4): Add `trails resolve` to recover selected generated app locks from resolved sources and verified Git parent evidence while preserving force audit history.

  Make force retention kind-aware and idempotent, keep orphaned events at graph level, and report pending events for every supported entry kind without conflating distinct timestamps or reasons.

  Keep retained audit warnings out of contract-break comparisons, report timestamp-only audit changes, and prevent lock path replacement from redirecting recovery writes. Byte-identical recovery needs only read access to the selected lock.

### Patch Changes

- [`bee00cf`](https://github.com/outfitter-dev/trails/commit/bee00cf34392b0d620220fdc23dd59aff1ced744): Update newly generated apps to Bun 1.4.4 type definitions while preserving the Bun 1.4.0 runtime floor.

  Allow scaffold reruns to upgrade the prior generated `^1.4.3` Bun type range while preserving customized-pin conflicts and dry-run behavior.
- [`69d34ae`](https://github.com/outfitter-dev/trails/commit/69d34aeb43d36a36541ea3f611d3457ef359446f): Refuse to compile over unreadable committed locks so retained force audit history cannot be silently discarded. Report conflict markers and unsupported lock formats with recovery guidance instead of directing readers to regenerate a damaged lock.
- [`372781f`](https://github.com/outfitter-dev/trails/commit/372781f7658c5642145ac2e94f56ef6414d9e59a): Preserve `z.null()` contracts as `{ type: 'null' }` in JSON Schema, including nested object fields and union branches.
- [`dffba59`](https://github.com/outfitter-dev/trails/commit/dffba590dc569d1af8e93fe449ee8be8aa6d689e): Require explicitly authored actor evidence on execution permits, retain optional issuer and finite millisecond expiry, and derive collision-free issuer-qualified subject keys. This is a breaking 0.x shape migration: custom adapters, contexts and inline CLI permits must supply `actors`, including `[]` when no acting party is known.

  Retain validated JWT attester, expiry and current-first actor chains without inventing actor namespaces or trusting caller provenance. Preserve full permits at existing authentication boundaries and update test factories and generated permit commands.

  Carry identity evidence through traces, queries and OTel output. Upgrade version-2 developer trace stores without deleting records; preserve unknown historical actors separately from known empty chains. See the permit identity migration guide for compatibility details.

  The RPC conformance suite's shared writer permit now carries `actors: []`, so hosts running `createRpcConformanceCases` need no change.
- [`88bd873`](https://github.com/outfitter-dev/trails/commit/88bd8731e495ea12562cca2a8c3324c0e2d48348): Add the `mcp-http` release smoke. `trails release smoke --check mcp-http` (repo wrapper `bun run mcp:http-smoke`) serves the demo app's MCP surface through the fetch-shaped handler, drives it with the official SDK client on the legacy and 2026-07-28 protocol eras, exercises the network credential posture, and probes the Host and Origin boundary with raw requests. The `release.smoke` trail's `check` input accepts `mcp-http`, and `all` now includes it.
- [`3b1aad4`](https://github.com/outfitter-dev/trails/commit/3b1aad47284f8286ec4c5132cdb122efbf0793dd): Expose Topography-owned entry hashing and use it for watch-mode change detection, preserving existing hash bytes and rerun behavior.

## 0.2.5

### Patch Changes

- [`45b11d1`](https://github.com/outfitter-dev/trails/commit/45b11d11be0af3b687fda5a281df99e513f36841): Keep fresh app-load mirrors in a private OS temporary owner outside the target worktree, so live Wayfinder and other read-oriented consumers work with read-only targets. Preserve import and lease lifetimes, guard scratch cleanup, and report actionable scratch allocation and write errors in ordinary JSON output.
- [`fc00f05`](https://github.com/outfitter-dev/trails/commit/fc00f0583aa53a77625ef71390761c29b7605b1f): Generate new projects with Bun 1.4 type declarations instead of the 1.3 line.
  The package consumer engine floor is Bun 1.4.0; repository development uses the
  existing Bun 1.4.2 pin. Bootstrap repairs older runtimes to that pin rather than
  accepting them directly. Strict checkout mode still requires the exact pin,
  and local compatible mode accepts only the pinned or newer 1.4 patch.
- [`d6fd8f9`](https://github.com/outfitter-dev/trails/commit/d6fd8f96e3e97a863dc39244bce7d606637806b3): Align example table columns and truncate input previews by terminal display cells, preserving Unicode graphemes and ANSI styles without changing ordinary ASCII output.
- [`0ebbb37`](https://github.com/outfitter-dev/trails/commit/0ebbb37280fa090a3dad53d0f738e3080204f777): Preserve Warden's explicit config path when resolving workspace identity and app selection. From a parent directory, an explicit descendant workspace config selects that workspace or the requested app within the discovery boundary. Workspace results report `config-path` selection provenance when the config selects the descendant workspace. Relative and absolute explicit paths reach Warden as the same resolved config file; existing in-workspace CWD selection and omitted-config discovery are unchanged.
- [`7f1d3dc`](https://github.com/outfitter-dev/trails/commit/7f1d3dc2030236f4f17dbf0295b0efe330114f8c): Keep workspace Wayfinder child queries, includes, relations, and overlays on one captured lock generation. Retry the query if a lock changes during snapshot capture.
- [`b84a0f8`](https://github.com/outfitter-dev/trails/commit/b84a0f898336046f09fc86dadc440eaeebd9ad64): Refresh the generated Node type scaffold pin to the compatible Node 25 declaration line.

  Reconcile the prior generated `@types/node` range (`^25.5.0`) to the current scaffold pin when rerunning `trails create` for standalone and workspace apps. Customized ranges still fail closed.

## 0.2.4

### Patch Changes

- [`cfeb154`](https://github.com/outfitter-dev/trails/commit/cfeb1547c9f866f34f94ff50c4a154d3638bb8b1): Accept GitHub stacked-PR merge evidence for `publish:auto`. A merged changeset source PR now earns trusted source evidence when its REST resource carries a GitHub `stack` object and required CI passed on its head SHA or merge SHA, recorded as `GitHub stack #N and required CI passed on <sha>`. Graphite merge-queue evidence and the `stack:boundary` label work as before. Standalone PRs and any unreadable or unrecognized response still fail closed to `publish:manual`.
- [`53ed05f`](https://github.com/outfitter-dev/trails/commit/53ed05fca576e0a4292133d035eb77eabc601dc9): Retry transient GitHub API failures in release policy reads. `githubJson` now retries 5xx responses and network errors up to four attempts with exponential backoff (1s, 2s, 4s) before failing, so an intermittent `500` from `/commits/{sha}/pulls` no longer fails the Release workflow's `label-release-pr` step. 4xx responses still fail immediately.

## 0.2.3

### Patch Changes

- [`807ebda`](https://github.com/outfitter-dev/trails/commit/807ebdaeabfee0cd06539dc9b86e3ba9a817ab40): Keep Warden scoped to the nearest fresh Trails app when a parent has another Trails source marker, and pass the operator's resolved project root to the shared Warden command.

## 0.2.2

### Patch Changes

- [`0ae6a5d`](https://github.com/outfitter-dev/trails/commit/0ae6a5de15fd36bff2997a163b2ce64772151514): Wait up to two minutes for npm metadata and dist-tags to converge during post-publish verification. Retain confirmed package proofs, bound in-flight npm probes by the same deadline, and fail immediately on registry access errors or newer tags without retrying publication.

## 0.2.1

### Patch Changes

- [`d785a07`](https://github.com/outfitter-dev/trails/commit/d785a07b458899a7da14999e9b7856b8a7446e66): Align current installation examples with the 0.2.1 scaffold correction and keep Homebrew version checks explicit while preserving the 0.2.0 repair guidance.
- [`d785a07`](https://github.com/outfitter-dev/trails/commit/d785a07b458899a7da14999e9b7856b8a7446e66): Keep automatic release eligibility when canonical version generation updates the root Bun lockfile and bundled skill framework metadata, while retaining the existing release provenance checks and rejecting other plugin files.
- [`fdef61f`](https://github.com/outfitter-dev/trails/commit/fdef61feeef9b2250d537640db147cb9a9e484bd): Update package installation guidance to reflect the verified npm and Homebrew 0.2.0 release, with the published CLI scaffold repair linked from its README.
- [`fdef61f`](https://github.com/outfitter-dev/trails/commit/fdef61feeef9b2250d537640db147cb9a9e484bd): Generate an explicit `@types/node` development dependency in fresh standalone and workspace apps so Node built-in imports resolve in cold installs.
- [`ef3c802`](https://github.com/outfitter-dev/trails/commit/ef3c802f7e5b6ca92b32b11d76c26517ef388b13): Exclude unrelated `.worktrees` checkouts from lock round-trip copies while preserving tracked inputs and explicitly selected lock fixtures.

## 0.2.0

### Patch Changes

- [`664e8bb`](https://github.com/outfitter-dev/trails/commit/664e8bb049e61f1d47cec1dd246606707af5d1a8): Point public installation examples at exact approved 0.2.0 versions and distinguish the prepared source release from pending npm publication.
- [`e19534f`](https://github.com/outfitter-dev/trails/commit/e19534f7b5cdaa2a8a8fba9267f1d27f766cb9da): Run lock round-trip smoke checks in a temporary copy of current working files so compile and cleanup do not rewrite caller lockfiles or overwrite concurrent edits.
- [`81fb41c`](https://github.com/outfitter-dev/trails/commit/81fb41c9c40b0a6052defedb1a8d9239d51c6671): Recognize generated stable version releases without a prerelease state file while retaining release-intent checks for source and manifest content changes.
- [`79d12ca`](https://github.com/outfitter-dev/trails/commit/79d12cae392436e21a1125f3517e08a6b38d12d0): Support the approved initial release on `latest` at `0.2.0`: recognize the unpublished `1.0.0` source reset and the old beta tag predecessor, while retaining downgrade guards for every other transition and requiring manual publication.

  Recognize the approved manual version PR in publication discovery with exact repository, branch, version, and label checks; preserve the normal bot-generated release path.

  Keep the generated Homebrew formula on version scheme 1 so ordinary upgrades move from the beta line to 0.2.0 and continue through subsequent releases.

  Derive generated library runtime ranges from the installed compiler package version so emitted libraries follow the 0.2.x release line and future version changes.
- [`b3ddf91`](https://github.com/outfitter-dev/trails/commit/b3ddf918ada8211f44983512e2bbdfbc5b66d722): Prepare the first normal Trails release at `0.2.0` on `latest`, replacing the unpublished 1.0.0 source release. The target advances the original `0.1.0` source minor, which was never published under the current package names. Public packages remain in lockstep. Update consumer installation guidance and provide a temporary manifest bridge for old 1.0 beta sources. Published beta versions remain unchanged; minor 0.x releases may carry documented breaking changes.

  The `1.0.0` section retained below records an unpublished preparation, not an npm release. Its accumulated changes are included in `0.2.0`; the section remains as source history alongside the published beta entries.

## 1.0.0

### Major Changes

- [`93607de`](https://github.com/outfitter-dev/trails/commit/93607deae7f5a6badb4fed40f9f6b7fef43c8b64): API simplification: unified trail model, intent enum, blaze, metadata.

  **BREAKING CHANGES:**

  - `hike()` removed — use `trail()` with optional `crosses: [...]` field
  - `follows` renamed to `crosses` (matching `ctx.cross()`)
  - `topo.hikes` removed — single `topo.trails` map
  - `kind: 'hike'` removed — everything is `kind: 'trail'`
  - `readOnly`/`destructive` booleans replaced by `intent: 'read' | 'write' | 'destroy'`
  - `implementation` field renamed to `blaze`
  - `markers` field renamed to `metadata`
  - `testHike` renamed to `testCrosses`, `HikeScenario` to `CrossScenario`
  - `surface()` now returns the surface handle (`Command` for CLI, `Server` for MCP)

- [`1eb5bdc`](https://github.com/outfitter-dev/trails/commit/1eb5bdc06142d8886f3870801b2ef71a0c5f3844): Rename first-class trail composition from the `cross` API family to the `compose` family across core contracts, testing helpers, topo projections, Warden rules, CLI scaffolds, and docs. `composes`, `ctx.compose`, `composeInput`, and `Compose*` type names are now the public authoring vocabulary; topo persistence migrates legacy composition rows and graph keys forward.
- [`abc8c68`](https://github.com/outfitter-dev/trails/commit/abc8c6872c83bdcb3a58ed8c2ee2c3ed58b4943d): Move the brief capability report from the bare `survey` flag surface to the role-anchored `survey.brief` trail.
- [`04e2a2e`](https://github.com/outfitter-dev/trails/commit/04e2a2e956a98d69b7ec7ed70b46ad1e3762afeb): Move saved contract diffing from the bare `survey` flag surface to the `survey.diff` trail, with optional `against` targets and `breakingOnly` filtering.
- [`ed171d5`](https://github.com/outfitter-dev/trails/commit/ed171d5c95da98c09ee6eb316d4dd65853228b6b): Split `trails survey` detail inspection into role-anchored `survey.trail`, `survey.resource`, and `survey.signal` trails while keeping bare `survey <id>` as an all-kinds lookup. Remove the temporary `survey --openapi` and `topo.show` CLI shapes. CLI command projection now supports executable parent commands with positional arguments alongside child commands.
- [`de30d6c`](https://github.com/outfitter-dev/trails/commit/de30d6c358048fba48822ac43b1c2cc04a3d30be): Introduce `topo.compile` as the canonical trail for writing `.trails` lockfile
  and surface artifacts, remove the `survey --generate` mode, and update drift
  guidance to point at the compile command.
- [`120caf5`](https://github.com/outfitter-dev/trails/commit/120caf57e6b6da4e01e53a1bff3a629cadf48d6e): Promote topo artifact commands to `trails compile` and `trails validate`.
- [`938f005`](https://github.com/outfitter-dev/trails/commit/938f0058de847c573299c6ff258ffd8511b94cb6): Cut CLI topo compile and survey diff surfaces over to the lock v3 artifact family. `topo.compile` now reports `topoPath` for `.trails/topo.lock`, survey diff accepts explicit `topo.lock` files and directories containing `topo.lock`, and new scaffolds no longer ignore committed root lock artifacts.
- [`10eae9a`](https://github.com/outfitter-dev/trails/commit/10eae9a96079dde67227191f670ba7ed1b40fef2): Migrate the Trails workspace to the documented `.trails/` layout: committed `.lock` files at the workspace root, ignored `cache/` for rebuildable derived data, ignored `state/` for mutable runtime state, and `.trails/config.local.{ts,js}` for local overrides. The default SQLite path is now `.trails/state/trails.db`. Workspace bootstrap creates only `cache/` and `state/` — the legacy `dev/` and `generated/` subdirectories are no longer created. Dev reset cleans both the new `.trails/state/` paths and legacy `.trails/trails.db*` and `.trails/dev/tracing.db*` paths for one cycle. Scaffold and workspace gitignores reflect the new layout.

  Workspace bootstrap is now owned by a single canonical source in `@ontrails/core`. The package exposes `ensureTrailsWorkspace()`, `WORKSPACE_GITIGNORE_CONTENT`, and `WORKSPACE_GITIGNORE_LINES`. `@ontrails/config` no longer exports its own `ensureWorkspace` (consumers should import from `@ontrails/core`). `trails create` now writes `.trails/.gitignore` during scaffolding so a fresh-scaffolded project's initial commit includes the workspace gitignore (resolves TRL-703).

### Minor Changes

- [`69057e9`](https://github.com/outfitter-dev/trails/commit/69057e9348006b2b70c9f6237572a5aa8de3ee1f): Add hierarchical CLI command trees and structured input, enforce established-only topo exports across surfaces, move developer topo and tracing state onto shared `trails.db` with pins and maintenance flows, and ship schema-derived stores through `@ontrails/store` and its Drizzle runtime.
- [`4fb20a6`](https://github.com/outfitter-dev/trails/commit/4fb20a68e1ed98972d99fed8b2df96bfa6804bd3): Derive deterministic, provenance-bearing vocabulary plan proposals from a minimal `from`/`to` seed, including morphology, public and compound identifier review, filename and reference-closure candidates, namespace census, and validated live-topo API preserves. Classified governed transitions retain their registry identity while routing every governed form to review instead of inventing a single safe successor.
- [`bb5a219`](https://github.com/outfitter-dev/trails/commit/bb5a219860a78fefa6122d32a3dc7b4550fa5a1a): Add the public `create.versions` trail (`trails create versions`). Scaffold dependency version derivation graduates from `scripts/sync-scaffold-versions.ts` into the `create` surface: check mode verifies `apps/trails/src/scaffold-versions.generated.ts` is current, write mode regenerates it, and the root script remains as a thin compatibility wrapper.
- [`5795bd2`](https://github.com/outfitter-dev/trails/commit/5795bd21abe44b0b91650c34981bf61080e4a7a3): HTTP surface and OpenAPI generation.

  **http**: New `@ontrails/http` package — framework-agnostic HTTP route projection. `surface()` derives routes from trail IDs, maps intent to HTTP verbs (read→GET, write→POST, destroy→DELETE), and maps error taxonomy to status codes.

  **trails**: Depend on `@ontrails/http` for `trails survey --openapi`.

- [`90d394c`](https://github.com/outfitter-dev/trails/commit/90d394c005fdf6b898ba7052d0b56755af0f4954): Derive nested worktree, repository, and submodule collection boundaries in the
  shared Source walker. Regrade and Warden now observe one directly targeted
  working tree per run, and Regrade audit summaries expose boundary skip counts.
- [`9518f5c`](https://github.com/outfitter-dev/trails/commit/9518f5cc892a87273a3bfdaa0d7319f98004ecb8): `trails regrade adjust <transition>` pulls a graduated transition back from consolidated history into an active plan minus the run ledger, preserving the stable transition id so subsequent applies append to the same history spine. Plan re-derivation (`regrade plan`) now carries `transitionId` forward from an existing active plan.
- [`d3215b0`](https://github.com/outfitter-dev/trails/commit/d3215b0966f13af2a72ece9adbcc2c68c70f81b6): Add governed file renames to vocabulary Regrade plans, with move-first derived reference closure and persisted policy-aware evidence across CLI and MCP.
- [`aa29fa7`](https://github.com/outfitter-dev/trails/commit/aa29fa7cb96ff7fd9cbd99ac6ef0d5540475ef42): Prove that one selected published or local-tarball Trails package matches the bytes installed in a downstream project throughout class-mode Regrade runs, saved-plan review, and prepared apply.
- [`714939d`](https://github.com/outfitter-dev/trails/commit/714939d6ec143c55a1aba55b65bd11a8a2bfbf1e): Stacked/phased regrades ride the primary tooling: class-mode Regrade plans accept `include` path globs so one transition can be applied in scoped parts that all append to the same consolidated history, and an authored `--name` keys multi-class transitions to a clean transition-name filename instead of concatenated class ids.
- [`65b362f`](https://github.com/outfitter-dev/trails/commit/65b362f65fa2a75e2121d1a8b31882d52fa0376b): Regrade history consolidates per transition, append-only: `regrade apply` appends a run entry stamped `{ planContentHash, lockHashAtRun }` to `.trails/regrade/history/<transition>.json` instead of overwriting lockhash-named files, identical re-runs are recognized as replays, the artifact carries a stable internal transition `id`, and `regrade check <transition>` verifies each recorded run at its own stamped lock. The report `history.status` union widens to `applied | checked | replay`.
- [`5a7d22a`](https://github.com/outfitter-dev/trails/commit/5a7d22ab9d674f86b28758f23c3e94a17efb5be1): Add three-tier vocabulary migration scope. Protected historical paths remain
  scanned and counted as `historical-by-policy` without being rewritten, while
  reports expose scope-tier totals and census-expected teaching-surface coverage
  through equivalent CLI and MCP plan schemas. Applied vocabulary occurrences
  remain auditable in history with an `applied` verdict, while policy-only
  evidence does not make an active plan stale merely by being recorded.
- [`8424b67`](https://github.com/outfitter-dev/trails/commit/8424b67d929b8e48d5e27dbf5b0d2347fde8e481): Make `run`, Wayfinder navigation and semantic diff, Warden, and shell
  completions use Config-owned project identity. Add stable `--app <id>`
  selection and structured project provenance, preserve partial saved workspace
  navigation, and require complete app-partitioned views for workspace diff.
  Preserve canonical sole-app discovery for standalone run and live Wayfinder
  consumers, and keep healthy shell completions available when configured sibling
  apps cannot load. Keep nested app completion suggestions inside the selected
  app, and retain selected project provenance plus authored inputs when running or
  listing trail examples. Preserve completed `--app` selection and typed
  `--root-dir` boundaries throughout dynamic completion, encode shell tokens
  through the internal variadic input without losing flags, spaces, or empty
  values. While an app value is still being completed, preserve its typed root
  but defer app-local module selection until the app is complete. Validate
  Config-owned identity on the same fresh Survey lease that derives live
  Wayfinder responses. Record the executed app identity as `executedAppId` on
  `run.examples` and `run.example` results so every listing and comparison names
  the app that produced it, including standalone single-app runs.

  Remove the superseded `buildWorkspaceTrailIndex()` package-workspace discovery
  API now that no operator consumer uses it as identity.

  Let Config-owning Warden consumers provide expected stable app bindings so topo
  identity is validated before any safe source fixes run. Require every configured
  app target to have committed app-local lock evidence before Warden claims the
  workspace is current.
  Expose deterministic per-app Warden drift evidence alongside the aggregate
  workspace verdict.
  Run the Warden artifact preflight for every topo-aware run that consumes saved
  lock evidence, including `--fix` runs, and run that preflight before a fixing
  run applies any safe source fix so invalid saved evidence can never rewrite
  source first. Reject `wayfind diff` baselines whose recorded lock hash or
  summary contradicts the embedded graph, including `--against-dir` directories.

- [`701ab85`](https://github.com/outfitter-dev/trails/commit/701ab85bd237e5fcf03725c56b70adb3612d6c15): Reuse fresh Regrade apply preflight evaluations without persisting cache state or weakening completion scans.
- [`a18a25d`](https://github.com/outfitter-dev/trails/commit/a18a25dfa4ca82e89efc1bd7c20c891c31386ea9): Update `trails warden` to use the shared `@ontrails/warden` command surface and final Sprint 1 flags.

  The integrated CLI now projects `--ci`, `--pre-push`, `--depth`, `--fail-on`, `--strict`, `--format`, `--lock`, `--drafts`, `--apps`, `--no-lock-mutation`, and the local Warden aliases into the same runner used by the package `warden` bin. The old `lintOnly`, `driftOnly`, and `tier` inputs are replaced by `--depth` and `--lock` semantics.

- [`5adb995`](https://github.com/outfitter-dev/trails/commit/5adb99551c2dda6190d46cce7f60bb08d63c99aa): Complete the v1 hard cutover from the authored `blaze` field to
  `implementation` across trail contracts, surface projections, tests, examples,
  and public source-analysis helpers. Existing applications must rename authored
  trail behavior fields and direct trail-object access before upgrading.
- [`88a6a62`](https://github.com/outfitter-dev/trails/commit/88a6a62a9e9e230ca6d368fa78dc3ece6c816204): Complete the v1 classification-first cutover from projection/project vocabulary
  to derive/derived for contract-owned fact production and render/rendered for
  surface presentation. Public type, helper, rule, relation, and report names move
  without compatibility aliases; ordinary repository/project nouns remain
  explicit preserves or structured review inventory.
- [`9f0842e`](https://github.com/outfitter-dev/trails/commit/9f0842ee9d7c7155d86a4fd023760ac0a5636f5d): Retire the temporary root vocabulary-cutover toolchain now that Regrade owns
  structured migration plans, safe rewrites, classification, census, CLI/MCP
  reports, and immutable history. Remove the obsolete source exemptions so
  Oxlint and Warden enforce the durable transition contract directly, and add a
  history-driven Regrade audit surface for current-tree regression checks.
- [`6712075`](https://github.com/outfitter-dev/trails/commit/67120754df3f614c7f4dd98be1fa0ba9d69b7765): Complete the v1 hard cutover from the `contour` domain-object declaration
  vocabulary to `entity` across contracts, topo facts, store helpers, Warden,
  Wayfinder, operator surfaces, examples, and generated locks. Existing
  applications must rename contour APIs, run `trails dev reset --yes` to discard
  pre-cutover local Topographer snapshots, and then recompile committed
  `trails.lock` artifacts before upgrading. Those derived snapshots are
  intentionally not read through a compatibility layer.
  The entity-shaped wire contract advances `TopoGraph` and split lock manifests
  from schema version 3 to 4; old split artifacts fail with regeneration guidance,
  while the canonical root `trails.lock` remains schema version 5.
  Wayfinder reports those stale rows as topo-store drift while keeping current
  committed lock facts available for inspection.
- [`7c05376`](https://github.com/outfitter-dev/trails/commit/7c05376a4ee2a66ef477d8f165205bf2fbbdc37f): `trails compile` and `trails validate` now collect adapter overlay overlays from the app module's `trailsOverlays` export and embed the validated facts as `overlays.<namespace>` in `trails.lock`, threading the registrations through every derivation site so compiled and freshly derived graphs stay hash-identical.
- [`adf6419`](https://github.com/outfitter-dev/trails/commit/adf64191ea9e458d7405465ab6fa96ca72ab574c): Add `trails wayfind --overlay <namespace>`: a generic read of namespaced lock overlays (adapter-contributed facts) from saved artifacts, listing available namespaces on a miss — new fact families become inspectable with zero wayfinder edits.
- [`c83d0b6`](https://github.com/outfitter-dev/trails/commit/c83d0b67ac928af1b44c1f2d2c4b36aa09a24a70): Inventory parser-native source comments and TSDoc as exact review-only entries
  for governed classified vocabulary transitions across CLI, MCP, and audit.
- [`93757ba`](https://github.com/outfitter-dev/trails/commit/93757ba102ae7ba8d9a7a6c17f119cda47d342a7): Expose ordered Regrade lifecycle phases and wall-clock timings across CLI and
  MCP completion results, with concise human CLI progress isolated on stderr.
  Keep topo-scoped JSON and JSONL environment selectors effective when the
  operator does not explicitly choose an output mode.
- [`fb0ba0a`](https://github.com/outfitter-dev/trails/commit/fb0ba0ab706bbdce470123e9a6fb2ef9f1822806): Convert the eight committed governed Regrade histories to canonical v3 receipts and remove the temporary schema-v2 compatibility path after migration.
- [`9a8b6e4`](https://github.com/outfitter-dev/trails/commit/9a8b6e4af394c76c11e6d0007e0f5f94d0be2cb3): Persist Regrade lifecycle runs as canonical v3 receipts with exact Git blob evidence and authored field provenance, and validate their compact classified-form projection independently in Warden.
- [`1e168b1`](https://github.com/outfitter-dev/trails/commit/1e168b16caa5014f641fea37d028820211fb2ae1): Resolve one shared project context for `trails compile` and `trails validate`.
  Configured workspaces now select apps through `--app` or app-root CWD, compile
  exactly one app lock without root fanout, validate either one app or the complete
  workspace, enforce configured topo-name binding and collection boundaries, and
  return machine-readable selection and completeness provenance. Project-root
  discovery can now be bounded to one working tree so linked and nested checkouts
  do not borrow identity from a parent collection. Without Git metadata the
  boundary walk continues to the outermost workspace declaration, so nested or
  overlapping workspaces fail closed with a typed error naming both roots instead
  of silently selecting the nearest one. Custom `--module` entries stay
  relative to the selected standalone app root, and complete workspace validation
  derives saved binding and freshness evidence once after validating each live app.
- [`3b5697a`](https://github.com/outfitter-dev/trails/commit/3b5697a90e09cd5173b61e2381356a46110d1cfb): Add the `run` trail family to `apps/trails` for direct trail invocation by ID. `trails run <id> '<inline-json>'` resolves the trail in the current app's topo and executes it through the shared `run()` pipeline from `@ontrails/core`, returning a typed direct-invocation envelope. `run.examples` lists authored examples and `run.example` executes one named example with an actual-vs-expected comparison. Single-app resolution only on this branch; multi-app workspace resolution plus `--app` override land in TRL-406. Not-found maps to `Result.err(NotFoundError)` and CLI exit code 2 via the existing error taxonomy. Self-hosted: the trail family authors happy-path and not-found examples, exercised by `testExamples(app)`.
- [`fbd42fc`](https://github.com/outfitter-dev/trails/commit/fbd42fcc249816bcee1b220bc4b555fda28c4d46): Unify structured CLI input around `--input <path|->` and `--input-json`.
  `--input` reads JSON from a file path or from stdin when the value is `-`;
  `--input-file`, `--stdin`, and the `structuredInputFieldByTrail` routing
  option are removed. Structured payloads now merge directly into each trail's
  typed input object, so `trails run` callers provide the inner trail payload
  under the run trail's `input` field.
- [`63d1aef`](https://github.com/outfitter-dev/trails/commit/63d1aef4c320b9981e647f7e21a4061e4a368a88): Add `--quiet` / `-q` flag to strip the `inner-trail-result` envelope from `trails run` stdout. On success, stdout becomes the inner value JSON only (no `{ kind, trailId, value }` wrapper). Composes with `--json` / `--jsonl` (those control format; `--quiet` controls envelope vs unwrapped). Wired as a global CLI flag via `outputModePreset()` so all commands surface it; the run-trail-specific unwrap logic lives in `apps/trails/src/cli.ts` next to the existing collision-recovery wrapper.
- [`5a3c245`](https://github.com/outfitter-dev/trails/commit/5a3c245e765ad61248ae312ecc1bae7d04cd7d49): Add `run.example` for named example execution. It loads a named example, executes the inner trail with the example's input, and compares actual vs expected per the example's contract (`expected` deep-equal, `expectedMatch` partial-match, or `error` class match). Returns a structured `RunExampleComparison` envelope with input/expected/actual/match/diff. The CLI surface helper prints an OK summary on match (exit 0), or a diff and `ValidationError` on mismatch (exit 1). Unknown example names produce `NotFoundError` (exit 2) with the available examples listed.
- [`93e9d44`](https://github.com/outfitter-dev/trails/commit/93e9d441516a68217d35625cfc1acf49e55d2152): Add `run.examples` for listing a trail's examples without executing. The split run family gives examples listing its own typed input and structured `RunExamplesListing` output (`{ kind: 'examples-listing', trailId, examples }`) instead of adding an `--examples` mode flag to `run`. The CLI surface helper formats text-mode tables (name + truncated input + outcome) and unwraps to a JSON/JSONL array when `--json`/`--jsonl` is set. Trails with no examples emit `No examples defined` (text) or `[]` (JSON). Unknown trail IDs still surface `NotFoundError` (exit code 2).
- [`8f5bda0`](https://github.com/outfitter-dev/trails/commit/8f5bda0b25e09e76d14296cc93776f57db9ba58d): Wire workspace topo discovery into the `run` trail with collision UX. `run` accepts an optional `app?: string` input that auto-projects as `--app <name>` on the CLI. Resolution flow: `--app` provided → use it; else if the trail ID is unambiguous in the workspace index → use the single owning app; else if colliding → return `Result.err(AmbiguousError)` whose message names the candidates and suggests `--app`. The CLI surface adds a TTY-aware bridge (`tryRecoverFromRunCollision`) that prompts via clack when stdin is a TTY and the trail returned an `AmbiguousError`, then re-executes with the chosen app. Non-TTY contexts surface the error and exit with code 1. Trail logic stays surface-agnostic; TTY detection and prompts live in the CLI bridge.
- [`c8caa5e`](https://github.com/outfitter-dev/trails/commit/c8caa5ed7b08e2407a37296651a5c6c6e67c4ec8): Wire the `--trace` flag for the `trails run` family. Adds `tracePreset()` to `@ontrails/cli` (registered via the `presets` option) and threads `'trace'` through `META_FLAG_CANDIDATES` so the flag is treated as CLI metadata (never routed into trail input). On activation, `apps/trails/src/cli.ts` installs a per-invocation memory sink before `surface()` runs and finalizes it in a `finally` block: the post-execution tree (rendered via `renderTraceTree` from TRL-411) goes to stderr; the result still goes to stdout. With `--trace --json`, regular `trails run <id>` emits a single JSON envelope on stdout that includes `tracing: TraceRecord[]`; `trails run example <id> <exampleName>` keeps its comparison envelope, and `trails run examples <id>` remains a metadata read. `--quiet` keeps the tree on stderr and the unwrapped value on stdout, while `--jsonl` streams items as before. Sink registration is per-invocation so concurrent runs don't bleed records.
- [`f4b90c9`](https://github.com/outfitter-dev/trails/commit/f4b90c90524c33a774b97d93dd25819d2ef82ccc): Add `--watch` for the `trails run` family. File-system events are cheap wake-ups; the rerun gate compares the resolved trail's surface-map entry hash so edits only rerun when the public contract for the watched trail changes. New `watchPreset()` exposes the boolean flag; `'watch'` is added to `META_FLAG_CANDIDATES` so the flag never routes into trail input. The watch loop in `apps/trails/src/run-watch.ts` runs once, then sets up a debounced (`100ms`) `node:fs.watch` filtered to `.ts`/`.tsx`/`.js`/`.mjs`/`.cjs` extensions in the trail's source directory. SIGINT closes the watcher cleanly. A short startup warmup window (`150ms`) suppresses the macOS FSEvents replay event that would otherwise produce a phantom rerun on first invocation.
- [`2a2e072`](https://github.com/outfitter-dev/trails/commit/2a2e072425e0ddb3329a0944883b2865238f5465): Compose `--watch` with the split `run example` command and `--trace` cleanly. Moves the `--trace` session install/finalize bracket inside `runSurfaceOnce` so each watch rerun gets a fresh memory sink and stderr tree (previously the sink was process-scoped and accumulated records across reruns, suppressing the per-rerun tree until SIGINT). Adds integration tests covering the example-comparison rerun loop, trace-record freshness across reruns, and error recovery (a thrown rerun does not exit the watch loop). Documents the TDD-in-terminal workflow in the Direct Invocation ADR draft.
- [`85c39c4`](https://github.com/outfitter-dev/trails/commit/85c39c4d17446193e31860c7cef71708a127c27e): Add shell completion infrastructure and trail-ID completion. New `apps/trails/src/completions.ts` exposes `renderCompletionScript('bash' | 'zsh' | 'fish', binName)` and `renderTrailIdCompletions(workspaceRoot, prefix)` (reads the workspace topo via `buildWorkspaceTrailIndex`). Two new trails register on the topo: `completions` (returns the completion script for a chosen shell) and `completions.__complete` (the dynamic suggestion endpoint that the static script delegates to at tab-press time). Per-shell logic lives in a `Record<CompletionShell, ScriptRenderer>` lookup; the dynamic dispatch table is keyed by subcommand so TRL-416 (example-name completion) lands as a new entry.
- [`6f5bf81`](https://github.com/outfitter-dev/trails/commit/6f5bf81ebf666e37aa4b5f72021a04ab7d00c966): Add example-name completion to the dynamic suggestion endpoint. When the user tab-completes the example-name argument in `trails run example <trail-id> <prefix>`, the completion returns the named trail's `examples` array (filtered by prefix, sorted). New `renderTrailExampleCompletions(workspaceRoot, trailId, prefix)` helper resolves the trail's owning app via the workspace index, loads the topo with `tryLoadFreshAppLease`, and derives examples via `deriveStructuredTrailExamples`. Recoverable load/lookup failures return typed `RecoverableCompletionError` values from the helper and are suppressed to `[]` only at the internal `completions.__complete` shell boundary so tab completion stays quiet.
- [`3d4e921`](https://github.com/outfitter-dev/trails/commit/3d4e921765ddd4dcef1296cca54bf635996f00b6): Add `trails completions install [--shell bash|zsh|fish]` for installing the completion script to the standard per-shell location. This is a CLI bridge command, not a topo trail: it uses `renderCompletionScript`, auto-detects `$SHELL` when `--shell` is omitted, creates parent directories as needed, and writes to:

  - bash → `~/.local/share/bash-completion/completions/trails`
  - zsh → `~/.local/share/zsh/site-functions/_trails` (user must add to `$fpath` if not already)
  - fish → `~/.config/fish/completions/trails.fish`

  Output reports `{ shell, path, created, message }`. Idempotent — second run reports `created: false` and overwrites with the freshest script. Detection failure (missing/unsupported `$SHELL`) returns `Result.err(ValidationError)` with a message naming the supported shells. Test seam allows injecting `homeDir` and `shellEnv` so the trail never mutates global state.

- [`863d473`](https://github.com/outfitter-dev/trails/commit/863d4739982eb744e2f5c0419045bf8ed0df25a5): Add three attachment scopes for typed layers — trail, surface, topo — with composition order **topo → surface → trail → blaze**. `TrailSpec` and `Trail` gain `layers?: readonly Layer[]` (default `[]`). `topo()` accepts `{ layers: [...] }` as the third options argument; the topo carries those layers and they reach the executor via `ExecuteTrailOptions.topoLayers`. The CLI's `surface()`/`createProgram()`/`deriveCliCommands` already supports a `layers` option; that now flows through `runTrailOnce` as `surfaceLayers`. The executor builds the layer chain `[...topoLayers, ...surfaceLayers, ...trail.layers, ...options.layers]` so topo wraps surface wraps trail wraps blaze (verified by composition-order tests at every level). Survey's `TrailDetailReport` adds `composedLayers: { topo, surface, trail }` so agents can introspect the layer chain per trail. Backward-compatible: every new field is optional with a non-undefined default; existing call sites are unchanged.
- [`802fdfc`](https://github.com/outfitter-dev/trails/commit/802fdfc0360800404c83f2255c6ac7c6f67fee45): Rename Warden guide manifest rule grouping from `category` to `concern` so the
  public JSON contract matches the source metadata field.
- [`1d53625`](https://github.com/outfitter-dev/trails/commit/1d536255fdcf1b7383c92c81dc33e40415bfce63): Teach `trails create` first-class standalone and configured-workspace layouts.
  Workspace scaffolds author literal `workspace.apps` identity, keep generated
  surfaces under `bin/`, report complete dry-run plans, and coach the normal
  post-install compile flow to derive app-owned locks with deterministic scaffold
  overlay provenance instead of writing workspace-root or `.trails` artifacts.
  Published scaffold commands include the required narrow `project:write` permit.
  Configured workspaces install the exact Trails operator at both the root and app
  so root-owned commands remain local under isolated Bun linking.
  Surface additions preserve an established legacy `src/` entry layout or
  TypeScript scope before an entry exists, failing closed when neither supported
  surface path participates, including through solution-style project references.
  Canonical legacy lint scope participates in that placement decision, while CLI
  addition preserves unrelated executable mappings in the app manifest.
  The operator pins and guards the audited TypeScript runtime that owns this
  prospective matching. Existing workspace app manifests reconcile missing
  scaffold-owned tooling without replacing unrelated metadata, configured app
  entries fail closed when they disagree with the scaffold-owned app module,
  surface placement is preflighted before scaffold writes,
  workspace hook configuration is written at the repository root, generated CLI
  and MCP entries carry optional app-authored overlays into runtime derivation,
  and rerun guidance names the same resolved surface paths the operation plan
  writes. Reruns reconcile a previously generated lint script as the established
  scope instead of a manifest conflict, while customized lint commands still fail
  closed. Reruns likewise upgrade a recognized prior generated `@ontrails/*` pin
  to the current release instead of conflicting on it, while customized ranges
  still fail closed. The `create` trail declares dry-run capability so derived
  surfaces expose `dryRunCapable` alongside the documented `--dry-run` flag.
- [`396136a`](https://github.com/outfitter-dev/trails/commit/396136a76fd0572a7837850f91537c270c8f17d9): Add the Trails operator MCP entrypoint with deferred surface facets and cold-context resources.
- [`b9a7d8a`](https://github.com/outfitter-dev/trails/commit/b9a7d8acdd3307c1a8dc6f03bcdb5674b49afe08): Add generated release PR policy automation with managed publish/channel/release
  labels, stack-boundary source evidence, and inverse active-changeset release
  fact validation.
- [`f6fdc62`](https://github.com/outfitter-dev/trails/commit/f6fdc62de1088f35a5615760261e11411a22a690): Add structured Warden remediation guidance to rule metadata, diagnostics, report output, and the `trails warden` result schema.
- [`a10ffa4`](https://github.com/outfitter-dev/trails/commit/a10ffa4efe655e0a6e800b362f8e7e3f5373e136): Add a Warden guide manifest projection and expose it through `trails warden guide` in markdown, agent-json, and manifest formats.
- [`bd1bd96`](https://github.com/outfitter-dev/trails/commit/bd1bd96b90cd8b55f73061e4078a14cd75bed745): Require committed Regrade provenance for governed vocabulary transitions.

  Applied governed plans now expose deterministic transition, plan, source,
  safe-apply, and review-follow-up evidence through history results. Warden loads
  committed history into project context, cites it for reintroduced symbols, and
  rejects invalid or missing provenance for transitions that require Regrade in
  the workspace that owns the governed registry, without making downstream apps
  prove the framework's own migrations.
  Portable validation accepts the authoritative numeric file-rename counters
  persisted by Regrade history.

- [`082408e`](https://github.com/outfitter-dev/trails/commit/082408e32c16fd737d8899fc8c8a51fa0f61b3d9): Warn when a configured workspace contains a nested `trails.lock` outside `workspace.apps`, and reject a workspace-root aggregate lock without deriving app identity from either artifact.

  Make the Trails operator topo reproducible by keeping its authored examples free of temporary filesystem paths, so its committed app-owned lock validates deterministically.

  Replay known operator current-app examples through the selected Config entry, including the nested project input in the authored `run` example, so custom app layouts do not fall back to `src/app.ts` without rewriting matching fields in domain examples.

  Add `trails config explain` as the operator-owned inspection surface for source-static project and app identity. It reports the Config-authored catalog, selected extent, and selection provenance without loading app modules or reading locks.

  **BREAKING:** Remove the public `@ontrails/config` `configExplain` trail export. Library consumers that inspect resolved deployment provenance must migrate to `deriveConfigProvenance`; operators and agents that inspect Config-authored app identity must migrate to `trails config explain`. The broader config cascade stays deferred.

### Patch Changes

- [`4def007`](https://github.com/outfitter-dev/trails/commit/4def007a53c42881fba1d958a67f0c05f417e811): Move adapter source export scanning into adapter-kit and have `create.adapter`
  consume the shared helper.
- [`73622ae`](https://github.com/outfitter-dev/trails/commit/73622aec93125756d589af3e056d252bdb91169e): Thread `ResourceSpec.config` through the built-in auth resource. Resource config schemas that accept `undefined` now receive their parsed default when config values are omitted, and `authResource` can materialize the no-op or JWT adapter from typed config while preserving existing mock and override paths.
- [`e41c382`](https://github.com/outfitter-dev/trails/commit/e41c3829c2d692683b78c730e67fd5b17ac0ff4e): Document beta-channel install guidance in package and adapter README install snippets so consumers use explicit `@beta` (or pinned `1.0.0-beta.N`) tags instead of accidental `latest` resolution during the prerelease line. Adds the policy doc at `docs/releases/beta-channel-policy.md`, prints both `latest` and `beta` dist-tags in `bun run publish:registry-check`, and aligns plugin/skill install snippets.
- [`14714b8`](https://github.com/outfitter-dev/trails/commit/14714b858cda5277193fa1138749339b304b284f): Add a beta.15 to beta.19 downstream migration guide (`docs/releases/beta15-to-beta19.md`) that ties together package install, CLI/MCP/HTTP surface decisions, public output schemas, contract testing, resource mocks / `unmockable`, error taxonomy, observability, Topographer artifact workflow, layer evolution, the `cross`→`compose` composition rename, trail-versioning runtime adoption, and adapter authoring. Linked from `docs/index.md` Release Notes and cross-references the focused migration guides under `docs/migration/`.
- [`a4ddf4d`](https://github.com/outfitter-dev/trails/commit/a4ddf4d9726fe581ef54ad26c68438088a6fa417): Prepare the Trails CLI for beta.15 release publishing: derive the CLI version from package metadata, scaffold publishable package ranges, add HTTP surface generation, include the scaffold toolchain dependencies, and avoid generating unsupported Warden flags.
- [`41276d2`](https://github.com/outfitter-dev/trails/commit/41276d2d5718cdece4d77bea28b7bf9f196912cd): Expose a shipped surface projection inventory through survey output and trail detail reports.
- [`04a6057`](https://github.com/outfitter-dev/trails/commit/04a6057502281fb81d1eb77df140d07181bfdd07): Clean generated release output by suppressing internal dependency cascade noise in package changelogs and rendering generated release PR and GitHub Release notes from the same Highlights, Changes, and Package Versions summary.
- [`f42ca6e`](https://github.com/outfitter-dev/trails/commit/f42ca6e40b29155acec446e5bf44e52e014466bd): Hard cutover: the CLI consumes `cli` bindings from the app-authored surfaces overlay. Scalar bindings behave identically to the removed cliAliases (parity-tested) — the binding name splits on `.` into a transparent synonym command path for exactly one trail. List bindings arrive as command groups: each expanded member trail gets a group-prefixed route that dispatches the member trail with its identity preserved, and a singleton list stays a group. Expansion is fail-fast boundary validation: a scalar binding resolving to zero or multiple trails, or a group with an empty member union, is a `ValidationError` naming the binding. `DeriveTopoGraphOptions.cliAliases`, the `cliAliases`/`trailsCliAliases` app-module export convention, and the per-kind compile lift are deleted; `deriveCliCommands`/`createProgram` take `overlays` instead of `aliases`, and both topo-graph derivation pipelines expand the same bindings through one shared helper so runtime CLI routes and lock routes come from one semantic. A leftover legacy export is now a Warden error (`no-legacy-cli-alias-export`) naming the `surfaceOverlay({ cli: { ... } })` rewrite.

  This is a breaking API removal shipped under the lockstep beta patch convention (pre-1.0 hard-cutover posture, zero external adoption); the removed options have no deprecation window by design.

- [`25f3c5c`](https://github.com/outfitter-dev/trails/commit/25f3c5ca3e4e7d5ec105f06384111a2ec37c7b72): Add the dedicated `@ontrails/commander` adapter package and move the Commander runtime out of the `@ontrails/cli/commander` subpath. Extend the repo-local package-source guardrails to cover adapter package source as the Commander runtime moves under `adapters/`.
- [`f20cb51`](https://github.com/outfitter-dev/trails/commit/f20cb518b0e12c6491c959d14e19af8b2011b820): Update generated CLI scaffolds and current-facing docs to use the dedicated `@ontrails/commander` adapter package.
- [`f3c4fef`](https://github.com/outfitter-dev/trails/commit/f3c4fef87617461a20b641d60f359dab3c625ca8): Export a shared `escapeRegExp` helper from core and migrate first-party callers off local copies.
- [`cb0a9d8`](https://github.com/outfitter-dev/trails/commit/cb0a9d8fe294494fb3e026d1f066ab5281b3557c): Export shared workspace package discovery helpers from core and migrate first-party discovery callers.
- [`91328d3`](https://github.com/outfitter-dev/trails/commit/91328d340bd04a8a7aeec560151fc2594dd7408f): Make `trails create` reruns reconcile existing scaffold files instead of overwriting present files and then failing on existing surfaces.
- [`6471b73`](https://github.com/outfitter-dev/trails/commit/6471b733890917adfc969742c3b94a4e1ae468e9): Preserve the original `create.scaffold` Result boundary when `trails create` cannot scaffold a project.
- [`578731d`](https://github.com/outfitter-dev/trails/commit/578731d36aab7311b5dace6dddaca60894935a96): `trails doctor` now returns the underlying validation error when the app topo is invalid, instead of crashing with a redacted "Internal server error". The diagnostic command reports the diagnosis: validation failures surface with their category, message, and (with the commander detail rendering) the issue list.
- [`bafde1f`](https://github.com/outfitter-dev/trails/commit/bafde1fc8172abb8d8617f69a3c7a70667626d10): Fresh derivations now collect app-module overlays through the shared channel compile uses. `@ontrails/adapter-kit` exports `resolveTrailsOverlays()`, the one reader of an app module's `trailsOverlays` export; the compile-path fresh app lease and Warden's fresh topo loading both go through it, making per-namespace drift asymmetry structurally impossible. Warden drift checks (`checkDrift` now accepts derive options carrying overlays) and the topo-aware rule context graph derive with the same overlays the committed lock embeds, so rules like `surface-overlay-coherence` fire on standard runs. Stale drift results name the drifted overlay namespaces (`DriftResult.driftedOverlayNamespaces`) and point at `trails compile` as the remediation.
- [`51aac45`](https://github.com/outfitter-dev/trails/commit/51aac45a2863424bc14eae11688ebd3990ba1948): Add `entity.list` and `entity.delete` trails to the generated entity starter so fresh scaffolds model complete CRUD coverage.
- [`20d7a5c`](https://github.com/outfitter-dev/trails/commit/20d7a5c8e675fd3ecd8c29441bbd8a99b5c64ed0): Enforce the shared safe error projection policy for public error bodies, diagnostics, serialized payloads, and CLI stderr.
- [`b077fb7`](https://github.com/outfitter-dev/trails/commit/b077fb7ba6d9724cac6f0e59bc3fec9aec28984c): Add the export-restructure Regrade class family (TRL-1210). `export-restructure:cli-aliases` inverts legacy `cliAliases`/`trailsCliAliases` exports into `surfaceOverlay({ cli })` bindings inside the module's `trailsOverlays` export — adding the `@ontrails/core` import, deleting the legacy export, and routing anything it cannot prove safe (computed keys, spreads, in-module `aliases:` references) to `needs-review` with the exact target shape named. `export-restructure:mcp-trailheads` projects call-site MCP trailhead maps into `surfaceOverlay({ mcp })` group bindings: it rewrites in place when the same module exports `trailsOverlays`, and otherwise emits a classified `needs-review` handoff naming the module-overlay target while the call-site map stays as the richer-metadata override-in-context. Warden's fix-class union grows to `'export-restructure' | 'term-rewrite'`, `no-legacy-cli-alias-export` now advertises the `export-restructure` class, and `loadWardenRegradeClasses` supersedes `loadWardenTermRewriteClasses` (still exported) as the full Warden-routed class loader. Class-mode Regrade also gains the full plan lifecycle: `trails regrade plan --type class --class-ids ...` writes a `.trails/regrade/<slug>.json` plan carrying class ids, scope, and intent, `regrade check` re-runs the dry run and gates on outstanding rewrites or review, and `regrade apply` applies and graduates the plan to `.trails/regrade/history/<slug>-<hash>.json` — the same plan → check → apply → history evidence trail vocabulary regrades already had, now available to structural transforms. The class family ships for downstream apps bridging the pre-1.0 gap, so pre-cutover alias exports and trailhead maps migrate mechanically instead of by hand.
- [`533f1f9`](https://github.com/outfitter-dev/trails/commit/533f1f9318e7e81feba7ff52096472598577c723): Render concrete release versions in Homebrew formula URLs without a redundant explicit version declaration.
- [`7065b55`](https://github.com/outfitter-dev/trails/commit/7065b55568dced6df9f8687288842cdbbfd7f6e4): Fix two blocking bugs from real-world migration:

  - Published packages now resolve correctly (workspace:^ instead of workspace:\*)
  - Error forwarding works across different success types (Err no longer carries phantom T)

- [`42a87c1`](https://github.com/outfitter-dev/trails/commit/42a87c1b8691c2fad94ba45175b6eec0219f4594): Fix workspace dependency resolution in published packages. Now using bun publish
  which correctly replaces workspace:^ with actual version numbers.
- [`e898cc4`](https://github.com/outfitter-dev/trails/commit/e898cc4042ffa66f977b425a98419ee77183f27d): Add repo-level Knip dead-code detection and remove stale internal exports and unused package dependencies surfaced by the new check.
- [`81373bc`](https://github.com/outfitter-dev/trails/commit/81373bc5e980bb06d56fb06af4f0986f72e318c7): Wave-2 MCP cutover to the app-authored `surfaces` overlay. The overlay's `mcp` bindings are now the authored, lockable default for the MCP surface: a list binding derives one grouped trailhead tool (member selection in `{ trail, input }`, member identity preserved in `{ trail, output }`, deterministic derived description), and a scalar binding derives an additional tool synonym whose MCP-safe name is published verbatim and must expand to exactly one trail. `deriveMcpTools`/`createServer` accept the new `overlays` option; `@ontrails/core` gains `expandMcpSurfaceBindings` and `deriveMcpTrailheadDescription`.

  The call-site `CreateServerOptions.trailheads` map survives as permanent override-in-context design, not a compatibility bridge: when both channels are present, the call-site map wins at runtime. Warden's new `trailhead-override-divergence` rule (warn) names both sides when a call-site map's binding names or member selectors diverge from the authored overlay default.

  Topographer now derives `graph.trailheads` from the overlay's `mcp` list bindings in both `deriveTopoGraph` and the store-side graph build, so trailhead facts flow from compiled locks into Wayfinder reads for the first time. The never-wired `DeriveTopoGraphOptions.trailheads` option and the `TopoGraphTrailheadDeclaration`/`TopoGraphTrailheadTrailSelector` types are removed — a beta-window hard cutover of an option no caller could reach; author the equivalent `mcp` list binding in `surfaceOverlay({ mcp })` instead.

- [`52425c5`](https://github.com/outfitter-dev/trails/commit/52425c515a09a166dd4af0a695cd9676a2c6e818): Consolidate registry verdicts behind one shared `packageRegistry` classifier.

  `apps/trails/src/release` now derives every package's registry state — `complete`, `needs-publish`, `first-time-package`, `needs-tag-repair`, `tag-points-ahead`, `registry-inaccessible` — from a single `classifyPackageRegistryState` function, fed by an exact-version probe (`npm view <name>@<version>`). The release policy engine and the registry preflight both consume it, so their verdicts can no longer drift, and the missing "is the target version actually published" fact is now first-class.

  The preflight check is phase-aware: `publish:registry-check` (ready) treats an unpublished target or a behind dist-tag as expected pre-publish work rather than a failure, while `publish:registry-check:published` still requires every package to be fully published and tagged. This fixes the confusing failure seen when the repo is several releases ahead of the published `beta` tag. Exact-version probes run with bounded concurrency so release checks stay responsive. No publish or dist-tag mutation is performed.

- [`200bece`](https://github.com/outfitter-dev/trails/commit/200bece897d79af9029492d7cbbe400cf9e4d25c): BREAKING: rename auth connector vocabulary to adapter.

  This stays on the current `1.0.0-beta` prerelease line: the package is part of
  the fixed `@ontrails/*` beta group, so beta-breaking API renames advance the
  next beta rather than opening a stable-major release line.

  - `AuthConnector` -> `AuthAdapter`
  - `authConnectorSchema` -> `authAdapterSchema`
  - `JwtConnectorOptions` -> `JwtAdapterOptions`
  - `createJwtConnector` -> `createJwtAdapter`
  - auth resource config discriminant `{ connector: 'jwt' | 'none' }` -> `{ adapter: 'jwt' | 'none' }`

  The `@ontrails/permits/jwt` subpath is unchanged. The internal `connectors/`
  source directory becomes `adapters/`. See
  `docs/migration/connector-to-adapter.md` for the full rename map.

  The Trails CLI package updates its generated auth-resource configuration to use
  the new `adapter` discriminant.

- [`3395234`](https://github.com/outfitter-dev/trails/commit/33952349f2d475b170376a63587c89e50be3247a): Move store adapter-binding helpers to `@ontrails/store/adapter-support` and topographer direct database/admin helpers to `@ontrails/topographer/backend-support`, keeping root exports focused on contract-level APIs.
- [`5510807`](https://github.com/outfitter-dev/trails/commit/55108073ced79ed6402b665474ba665d1529d2ff): Treat npm `ETARGET` exact-version probes as unpublished target versions during registry readiness checks.
- [`19406e0`](https://github.com/outfitter-dev/trails/commit/19406e06f825c5ba4460b153eaf2ade721a749d7): Classify unauthenticated scoped-package dist-tag fallbacks as first publications after npm has already reported the package missing, and preserve registry probe details in release-policy blockers.
- [`b0ff8b9`](https://github.com/outfitter-dev/trails/commit/b0ff8b997bf75d1425b76746e2d5375cba273258): Teach the registry preflight to verify first-time package publishes when npm's package summary lags behind dist-tags and tarball availability.
- [`e2f3d23`](https://github.com/outfitter-dev/trails/commit/e2f3d23b26dddf7daa2024bf8d297471f317cd59): Default Regrade reports to actionable entries, add skip counts grouped by
  reason, and expose an `includeEntries` option for full report inventories.
- [`d8a2e7a`](https://github.com/outfitter-dev/trails/commit/d8a2e7a3e89ac06c1f594ef845ea18acaf58ea64): Preserve governed conversion provenance when Regrade appends a run to an existing v3 receipt.
- [`9be2b7e`](https://github.com/outfitter-dev/trails/commit/9be2b7e9b4f054d10c26e68ff71aea30d2713738): Load project-local Warden term-rewrite rules from the Regrade root so repo-owned
  migration classes can run through `trails regrade`.
- [`47f782c`](https://github.com/outfitter-dev/trails/commit/47f782cd6142f9359551490ead24e15b38f8ef76): Add occurrence-level vocabulary regrade reports with plan, ledger,
  and completion-gate facts. The Trails `regrade` operator command now supports
  positional `<from> <to>` regrade runs and exposes the same capability through
  the curated MCP surface.
- [`0c40138`](https://github.com/outfitter-dev/trails/commit/0c40138efb962e779710daa172bdfd756d9d992f): Harden vocabulary regrades by deferring Markdown code contexts for review and
  exposing structured preserve rules through the Trails `regrade` command.
- [`ee9f3ae`](https://github.com/outfitter-dev/trails/commit/ee9f3ae0c1f42e371bae6568c00bbdfccb4da677): Let Warden fix capabilities declare downstream scan targets and have Regrade
  honor those targets for Warden-backed term-rewrite classes.

  Dogfood the first safe facet-to-trailhead prose rewrite through project-local
  Warden rules and Regrade.

- [`40cd7b4`](https://github.com/outfitter-dev/trails/commit/40cd7b4018db67351d418adee536cfe806ac712a): Add a release-pack coherence guard that runs packed package validation for generated release branches and package release metadata changes.
- [`7cca56b`](https://github.com/outfitter-dev/trails/commit/7cca56bdf3802826f2d4d338ee490d261cb8e52b): Keep ordinary source pull request labels out of generated release policy by requiring the canonical `changeset-release/main` head route during release PR discovery.
- [`9d679cf`](https://github.com/outfitter-dev/trails/commit/9d679cff5a5899ba45182fff849d7fbef30ca9cf): Make generated release publish policy gather CI proof only for `publish:auto`, reuse generated release PR head proof when it matches the released tree, tolerate duplicate pending checks after a required check has passed, and log registry readiness separately from publish authorization.
- [`32dc2f3`](https://github.com/outfitter-dev/trails/commit/32dc2f34706bf0f729a6f9187dd31ac2e53567b9): Let generated release PR labeling treat trusted Graphite merge-queue proof with green required CI as source stack evidence for `publish:auto`, alongside explicit `stack:boundary` labels.
- [`d40430d`](https://github.com/outfitter-dev/trails/commit/d40430d65f2169178e27147bf120296df67fe418): Remove the retired `@ontrails/logging` workspace from the prerelease package set. Use `@ontrails/observe` for log and trace sink contracts and `@ontrails/observe/logtape` for LogTape forwarding.
- [`742387e`](https://github.com/outfitter-dev/trails/commit/742387ea27e1f9fb9490147b871ae8c5a59903ae): Allow release checks to recognize changeset edits that only remove release rows
  for packages absent from the live workspace while rejecting any additional
  changes hidden beside that cleanup.
- [`5efa32c`](https://github.com/outfitter-dev/trails/commit/5efa32c7768b9641b0144044b50096a0f6d67261): Generate project-level `AGENTS.md` and `CLAUDE.md` guidance so new Trails apps
  start with canonical agent instructions.
- [`c5258ea`](https://github.com/outfitter-dev/trails/commit/c5258ea72b4ade6e3651d34ef6f0d367a5cf42aa): Fix the scaffolded AGENTS.md layer guidance to say "cross-cutting trail wrapping" — the cross→compose vocabulary cutover had renamed the standard English collocation, so every generated app shipped the nonsense phrase "compose-cutting".
- [`88c0316`](https://github.com/outfitter-dev/trails/commit/88c0316357c980bf398b7a03d6770d161f3f9522): Generate a contextual `README.md` for new Trails projects with first-run
  commands, selected surfaces, starter notes, and agent guidance pointers.
- [`99154d4`](https://github.com/outfitter-dev/trails/commit/99154d4d5889cc016c61f63c21410b73aff86a5b): Generate `tsconfig.tests.json` in new Trails projects so root test files are
  covered by editor TypeScript tooling without changing build output.
- [`8a1a176`](https://github.com/outfitter-dev/trails/commit/8a1a1768b5508db338813ac4595e95c82fb9ec8a): Reject workspace scaffolds nested beneath an existing configured Trails
  workspace before creating target files while allowing child workspaces beneath
  ancestor standalone Config. Workspace reruns also reject preserved app entries
  whose runtime-selected topo ID is statically proven to conflict with the
  configured app ID; dynamic, indirect, and post-construction mutation forms
  continue to defer binding validation to runtime commands.
- [`851a2a3`](https://github.com/outfitter-dev/trails/commit/851a2a3cb805993d16ef74d43d3c963f286cce15): Derive trail caller and blaze input types from the authored input schema while keeping one public input contract.
- [`00f7093`](https://github.com/outfitter-dev/trails/commit/00f7093132a50c49b7bc2dcf9eef98f9424fd2e0): Add resources as a first-class primitive.

  Resources make infrastructure dependencies declarative, injectable, and governable. Define a resource with `resource()`, declare it on a trail with `resources: [db]`, and access it with `db.from(ctx)` or `ctx.resource()`.

  **Core:** `resource()` factory, `ResourceSpec<T>`, `ResourceContext`, singleton resolution in `executeTrail`, in-flight creation dedup, `isResource` guard, `findDuplicateResourceId`, topo resource discovery and validation, `resources` field on trail specs.

  **Testing:** Auto-resolution of `mock` factories in `testAll`, `testExamples`, `testContracts`, and `testCrosses`. Explicit `resources` overrides with correct precedence (`explicit > ctx.extensions > auto-mock`). Resource mock propagation through cross graphs.

  **Warden:** `resource-declarations` rule validates `db.from(ctx)` and `ctx.resource()` usage matches declared `resources: [...]`. `resource-exists` rule validates declared resource IDs resolve in project context. Scope-aware AST walking skips nested function boundaries.

  **Surfaces:** Resource overrides thread through the CLI, MCP, and HTTP surfaces.

  **Introspection:** Survey and surface map outputs include resource graph. Topo exposes `.resources`, `.getResource()`, `.hasResource()`, `.listResources()`, `.resourceIds()`, `.resourceCount`.

  **Docs:** ADR-009 accepted. Unified resource guide, updated vocabulary, getting-started, architecture, and package READMEs.

- [`78575d5`](https://github.com/outfitter-dev/trails/commit/78575d5193242053b4dc1f4fa6150b94bacaff44): Discover owner-package subpath adapter subjects in shared adapter checks and
  enable `trails create adapter --placement subpath` to generate immediately
  checkable owner subpaths.
- [`a4727ec`](https://github.com/outfitter-dev/trails/commit/a4727ec0923cd37f87fd75d3f8c37cf3424ecef4): Sync Bun lockfile workspace metadata during package versioning so generated release PRs cannot carry stale first-party package versions.
- [`492f71c`](https://github.com/outfitter-dev/trails/commit/492f71c27c903e1fcd86c9a8a46ced2e8cee0ef1): Move CLI, MCP, HTTP, established-surface, and surface-parity helpers behind explicit subpaths so root contract testing imports no longer require optional surface peers. The Trails CLI scaffolder now emits `import { testAllEstablished } from '@ontrails/testing/established'` for generated verification.
- [`331e3a9`](https://github.com/outfitter-dev/trails/commit/331e3a90e2094ca3f10a206e6bbbe379301283b2): Relocate the topo-store public API from `@ontrails/core` to `@ontrails/topographer` per ADR-0042. Generic `trails-db` helpers (`openReadTrailsDb`, `openWriteTrailsDb`, `ensureSubsystemSchema`, `deriveTrailsDbPath`, `deriveTrailsDir`) stay in core because tracing and other subsystems share them.

  Breaking pre-1.0 beta change. Update consumer imports:

  ```diff
  - import { topoStore, createTopoStore, createMockTopoStore, createTopoSnapshot, listTopoSnapshots, pinTopoSnapshot, unpinTopoSnapshot, createStoredTopoSnapshot, getStoredTopoExport, countTopoSnapshots, countPinnedSnapshots, countPrunableSnapshots, pruneUnpinnedSnapshots } from '@ontrails/core';
  + import { topoStore, createTopoStore, createMockTopoStore, createTopoSnapshot, listTopoSnapshots, pinTopoSnapshot, unpinTopoSnapshot } from '@ontrails/topographer';
  + import { createStoredTopoSnapshot, getStoredTopoExport, countTopoSnapshots, countPinnedSnapshots, countPrunableSnapshots, pruneUnpinnedSnapshots } from '@ontrails/topographer/backend-support';
  ```

  The same root move applies to types `ReadOnlyTopoStore`, `MockTopoStoreSeed`, `TopoSnapshot`, `TopoStoreRef`, `TopoStoreExportRecord`, `TopoStoreResourceRecord`, `TopoStoreTrailRecord`, `TopoStoreTrailDetailRecord`, `CreateTopoSnapshotInput`, and `ListTopoSnapshotsOptions`. The direct DB helper type `StoredTopoExport` moves to `@ontrails/topographer/backend-support`.

  Core newly exports `activationSourceKey`, `projectActivationSourceDeclaration`, `activationSourceDeclarationSignature`, and the `ActivationSourceProjection` type — these were already used internally and are now part of the public surface so `@ontrails/topographer` (the only consumer that needs them) can import them through normal package channels.

- [`8db145e`](https://github.com/outfitter-dev/trails/commit/8db145eeda955e55d000e52eb79a84cff755a9f8): Move activation report derivation into Topographer and keep the Trails app
  consuming the owner-held activation facts through a compatibility re-export.
- [`4bc8a99`](https://github.com/outfitter-dev/trails/commit/4bc8a9933c03a30d34a97530b712aecc183f5889): Clarify the Topographer artifact workflow around top-level `trails compile`, `trails validate`, and `trails diff` commands, including explicit diagnostics for retired `trails topo compile`, `trails topo verify`, and `trails topo check` attempts.
- [`4399fdb`](https://github.com/outfitter-dev/trails/commit/4399fdb21782ec877e36fcd76b37fa5f439aaf29): Renamed `@ontrails/schema` to `@ontrails/topographer`. Mechanical rename only — no API changes. Update import sites from `@ontrails/schema` to `@ontrails/topographer`. See ADR-0042 for the durable graph substrate doctrine.
- [`16cb740`](https://github.com/outfitter-dev/trails/commit/16cb74032ecea582161743d1d30647489772c0f1): Run examples and contract checks across live trail version entries, and project version-entry example coverage into topo and survey reports.
- [`dbd17db`](https://github.com/outfitter-dev/trails/commit/dbd17dbedff75ad58df2fa10875a436be2140888): Remove the unused legacy `@ontrails/logging` dependency from the Trails CLI app package.
- [`92e709b`](https://github.com/outfitter-dev/trails/commit/92e709bfaa4593ad46722bc9693adab510cf9ace): Declare explicit permit scopes on mutating built-in CLI trails and scaffolded entity starter trails.

  Preserve the resolved CLI permit on result callbacks so run-collision recovery can re-execute protected trails without losing authorization context.

- [`1f48342`](https://github.com/outfitter-dev/trails/commit/1f48342ae63e8332850fc0cbbafac29a31d41107): Preserve original Result error boundaries in CLI trails by returning existing Result failures directly instead of re-wrapping their errors.
- [`c14aa3a`](https://github.com/outfitter-dev/trails/commit/c14aa3aea8471236172dfad151629db60bed68f2): Report structured entry and graph force audit details from `trails doctor`.
- [`2df73cc`](https://github.com/outfitter-dev/trails/commit/2df73cc30ecb9dcd12bca5160cc8ae1416224373): Configure scaffolded Trails projects to allow `TODO :::` fieldwork markers while keeping standard `TODO:` warning comments blocked.
- [`d89a889`](https://github.com/outfitter-dev/trails/commit/d89a8893d6bc9e9f3a440fe5102069457f1c1630): Project selected Wayfinder graph-read trails into the Trails operator MCP surface alongside clearer first-class operator tools.
- [`b991263`](https://github.com/outfitter-dev/trails/commit/b991263e1cdef34b4787e690cc0187c1e8b07ef9): Retire the package-owned `regrade.downstream.report` trail wrapper so the Trails operator app owns the public Regrade surface while `@ontrails/regrade` exposes the reusable engine APIs and report schema.
- [`c75c6cc`](https://github.com/outfitter-dev/trails/commit/c75c6cc7eb2540f86827fab83d3940fb6702f344): Collapse the duplicate `diff` trail into the canonical `survey.diff` contract while keeping `trails diff` available as a CLI route alias.
- [`7b7cd6a`](https://github.com/outfitter-dev/trails/commit/7b7cd6a5ddadba3d0bfeee4a0e111320026ea962): Centralize the Trails operator root-directory and fresh-app lease preamble so topo-reading commands share the same load/release flow.
- [`c36aca9`](https://github.com/outfitter-dev/trails/commit/c36aca978c7e1561e68701c084241e5b3f85dcef): Preserve existing Result error boundaries directly and widen Warden pass-through
  coaching beyond trail blazes.
- [`1307568`](https://github.com/outfitter-dev/trails/commit/13075680e1c77c0a3abee36aaecce8cecad2f347): Centralize Trails config module path conventions, move local config overrides to root `trails.config.local.*`, scaffold the matching gitignore entries, and load project-local Warden rules from `.trails/rules.ts` or `.trails/rules/`.
- [`768cc79`](https://github.com/outfitter-dev/trails/commit/768cc79ca10947b8808b376e281e1a81131b4acc): Close missed projection vocabulary residue in Regrade internals and public
  error-rendering guidance, and keep lifecycle-ambiguous governed identifiers in
  the Warden review inventory instead of assigning them an unsafe automatic
  target.
- [`18a14e2`](https://github.com/outfitter-dev/trails/commit/18a14e220728be7108f3fe2864455c52305aef9f): Finish the v1 vocabulary reset cleanup by retaining the facet guard, adding a
  durable TopoGraph artifact-family guard, teaching the live lexicon directly in
  agent guidance, and replacing completed reset-family placeholders in public
  Regrade examples and CLI schema help.
- [`0fe873a`](https://github.com/outfitter-dev/trails/commit/0fe873a55eed2fc4e4d4242c070b65695627a01f): Normalize generated project guidance and scaffold ignores around the root `trails.lock` and committed `.trails/` control model.
- [`c1bc0d3`](https://github.com/outfitter-dev/trails/commit/c1bc0d390fb059cee40d34e4eacf861eb9cc5877): Add the `wayfind.outline` source-navigation trail and expose it through the Trails CLI and MCP surfaces.
- [`0d213b1`](https://github.com/outfitter-dev/trails/commit/0d213b13b0193c6997d99965516a960323d31f27): Enrich compact `wayfind outline --review` text with existing trail intent, schema, and example-count facts when saved graph artifacts are available.
- [`dbf4ff4`](https://github.com/outfitter-dev/trails/commit/dbf4ff4a73255e65e55e734b6796b6fcf7f4a07a): Emit structured CLI error envelopes for JSON/JSONL command failures and map compile-time Trails DB lock contention to a retryable timeout instead of a generic internal error.
- [`8e1c2ff`](https://github.com/outfitter-dev/trails/commit/8e1c2ff05ac0759a4a13b8106ec881a9b63732b4): Wire adapter and error fact selection into the unified `trails wayfind` command.
- [`da39b89`](https://github.com/outfitter-dev/trails/commit/da39b8980545a7911049d1a0366285c001ce39a7): Add the unified `trails wayfind` navigation command over targets, filters, and
  views, and remove the old `wayfind find` search alias during the v1 Wayfinder
  surface cutover.
- [`2059666`](https://github.com/outfitter-dev/trails/commit/2059666a81edca3f29cd885799dc26f2b73d7bdc): Add relational `trails wayfind` flags for downstream, upstream, and nearby graph navigation.
- [`2c08afe`](https://github.com/outfitter-dev/trails/commit/2c08afeec7f3c573e3cbc308c75a7ae53281c3c2): Expose MCP trail graph fact resources and enable them for the Trails operator MCP surface.
- [`4b538d1`](https://github.com/outfitter-dev/trails/commit/4b538d10ab03032f2873040cddcb70c5bb37a551): Start the `trails wayfind --source live` cutover by routing live overview and ID lookup through the fresh app survey path.
- [`dd98701`](https://github.com/outfitter-dev/trails/commit/dd98701815d51ace6f051dfb384a793caec3e7c3): Update CLI and agent guidance to teach the unified Wayfinder navigation surface and live-source bridge.
- [`f1e6efa`](https://github.com/outfitter-dev/trails/commit/f1e6efa4f383287f0b2196f48185699e7476b18c): Expand the Wayfinder dogfood smoke to exercise the unified navigation command shape.
- [`60fa8f5`](https://github.com/outfitter-dev/trails/commit/60fa8f5570bb9ad865bdb0bf0f3a24acb63a2cd6): Expose the saved graph diff as a distinct `wayfind diff` CLI command and MCP tool.
- [`a8e4dc3`](https://github.com/outfitter-dev/trails/commit/a8e4dc35cbc88a419dafa9082b31c51ae735526b): Clean up the Wayfinder navigation grammar before RC, including explicit pattern/query/file selectors, target-bound dependency and impact flags, drift-first provenance fields, stricter fires declaration diagnostics, and updated operator dogfood coverage.
- [`a528239`](https://github.com/outfitter-dev/trails/commit/a528239f52bc7f65328dd40c20a96afd73261b9b): Keep Wayfinder artifact drift aligned with rejected and force-annotated topo compiles.
- [`de79459`](https://github.com/outfitter-dev/trails/commit/de794590ed41ccdfab8ba674142206c7f5cc9e7c): Expand Wayfinder dogfood smoke coverage across demo graph facts, relation views, and artifact provenance failures.
- [`38cd9d6`](https://github.com/outfitter-dev/trails/commit/38cd9d63ad40ae45986f6bdb01109f383b3a19ab): Add a shared Trails config file loader that treats `trails.config.ts` as the natural primary while supporting JSON, JSONC, YAML, and TOML peer formats. Release and Warden config loading now consume the same loader and local overrides can be authored as data files.
- [`f8403c4`](https://github.com/outfitter-dev/trails/commit/f8403c4e3e2aabdef42c455b96c129344be5f590): Collapse normal topo compilation onto one root `trails.lock` envelope that embeds the TopoGraph, hash, and summary while keeping legacy `.trails/trails.lock` plus `.trails/topo.lock` readers for migration compatibility.
- [`371d19e`](https://github.com/outfitter-dev/trails/commit/371d19ea243507bfc7f85882373c40eb37476d52): Move the default `trails.db` location to the per-user Trails state store, expose deterministic state-store path helpers, stop scaffolding disposable `.trails/cache` and `.trails/state` directories, and update topo-store documentation for the global-state substrate.
- [`982a4d7`](https://github.com/outfitter-dev/trails/commit/982a4d7a85de9395967acd31004468c1a9baf3bf): Add Regrade path-scope exclusion globs for vocabulary runs and expose them
  through the `trails regrade` CLI/MCP contract.
- [`1540233`](https://github.com/outfitter-dev/trails/commit/154023327e100e9ac40cab893791829ff29145ed): Add Regrade scan inventory summaries that group matched files by extension and
  top-level path, with occurrence counts for vocabulary regrade reports.
- [`de878bd`](https://github.com/outfitter-dev/trails/commit/de878bd224ab73a7046187fc5e3da4691b71257f): Let Trails project config provide default Regrade vocabulary scope settings,
  with explicit CLI or MCP plan inputs overriding those defaults.
- [`a0126d9`](https://github.com/outfitter-dev/trails/commit/a0126d901b57648a3415dc71d692c71f78f93bb6): Add Warden `scope.exclude` globs through project config and the Trails CLI
  wrapper so governance runs can exclude local notes, scratch space, and generated
  state without dropping durable skills or plugin assets from scope.
- [`a079073`](https://github.com/outfitter-dev/trails/commit/a07907356d276e8fa717b355362b9ec4a73809da): Rename Regrade path-scope scan controls from `ignore` to `exclude` across CLI, MCP, and project config.
- [`6a26a08`](https://github.com/outfitter-dev/trails/commit/6a26a088480fe0b8ac6988566d2b52d4a73d91f6): Rename Warden governance scope controls from jurisdiction ignore settings to `scope.exclude` across config, CLI, and Trails surfaces.
- [`8e2603c`](https://github.com/outfitter-dev/trails/commit/8e2603c3652c1fbec79c598bf3040dc95758e901): Rename read-only topo helper exports from `build*` to `derive*`.
- [`7a3a25f`](https://github.com/outfitter-dev/trails/commit/7a3a25fcf87bfe43f004fd0655cc56b832ad1534): Rename version lifecycle result paths from `file` to `filePath`.
- [`fe72b84`](https://github.com/outfitter-dev/trails/commit/fe72b84f88f4b18025f3d1b9463ca99238662d99): Fold remaining Regrade and Warden scan-target surfaces onto the shared path-scope vocabulary.
- [`7d65189`](https://github.com/outfitter-dev/trails/commit/7d65189cc33408755fe07a0b5679f1ed01123455): Expose derived live-API preserve inventory in vocabulary Regrade runs and have the Trails operator regrade surface derive current facet API preserves from live topo and MCP surface facts.
- [`6e63e48`](https://github.com/outfitter-dev/trails/commit/6e63e483617b84cb6868d0c4d58d5b5a8d3b9ed2): Complete the v1 grouped surface-entry vocabulary cutover from facet to trailhead, including Regrade dogfood support for governed string literal renames and composed AST rewrite application.
- [`04bb8a4`](https://github.com/outfitter-dev/trails/commit/04bb8a42af4ada51a74b1d8c83697db92035b5e9): Expose vocabulary Regrade occurrence dispositions and disposition summary counts alongside mechanical verdicts.

  Accept explicit preserve-rule dispositions through the `trails regrade` CLI/MCP contract.

- [`d67558b`](https://github.com/outfitter-dev/trails/commit/d67558bea3bfa363ed57e0f4091b6eccbf2a7710): Run governed AST symbol renames from the registry-backed `trails regrade` command path, including MCP parity, while preserving derived live API forms.
- [`26786a1`](https://github.com/outfitter-dev/trails/commit/26786a14acbe9ed03f69adbdac22968891e33df1): Persist vocabulary Regrade plan artifacts, expose plan/check/preview/apply flows across CLI and MCP, and write applied plan history for reviewed vocabulary migrations.
- [`09f15de`](https://github.com/outfitter-dev/trails/commit/09f15def8fcc8c28b0d604f436e6eeed46da8f37): Stage wide-net Regrade expansion candidates as structured plan review inventory with evidence, status, and pending counts.
- [`a0517ef`](https://github.com/outfitter-dev/trails/commit/a0517efa01014754b1dc307169b21ae71a6e3620): Fresh app loading now resolves extensionless relative imports the way Bun does at runtime, so runtime-valid apps stay operator-loadable (`trails compile`, `trails warden`, and every other fresh-load path). When a relative import cannot be resolved at all, the failure is an actionable `ValidationError` naming the importer file and specifier instead of an opaque redacted "Internal server error".
- [`7f50fe2`](https://github.com/outfitter-dev/trails/commit/7f50fe2f9a8a93beff6c87c2e017c305a3555374): Add version lifecycle CLI trails for revising, deprecating, archiving, and diagnosing trail version entries.
- [`a89d469`](https://github.com/outfitter-dev/trails/commit/a89d4696aa78f3dda9394c14665ab3ea8c0f313c): Make `trails compile` → `trails validate` round-trip deterministically (TRL-1191). The per-user topo store no longer reuses previously stored JSON Schema bytes by zod definition hash — that hash cannot see `.describe()` metadata or object field order, so a warm store could serve pre-edit schema values into a freshly compiled lock and make `validate` report it stale immediately. Every snapshot now regenerates schema JSON from the live Zod schema, the store's graph hash goes through the same shared `deriveStableHash` path as `deriveTopoGraphHash`, and the committed `trails.lock` omits the wallclock `generatedAt` field so recompiling unchanged sources yields a byte-identical lock. `TopoGraph.generatedAt` is now optional; locks written by earlier versions still parse.
- [`a89d469`](https://github.com/outfitter-dev/trails/commit/a89d4696aa78f3dda9394c14665ab3ea8c0f313c): Make the per-user topo store an honest cache (TRL-1196). Every snapshot now records a content fingerprint of the app source set (`topo_snapshots.source_fingerprint`, store schema v14), `trails compile` reports it in its output, and Wayfinder artifact loading compares it against a freshly derived fingerprint — a mismatch surfaces as a `topo-store-source-fingerprint-mismatch` stale reason instead of silently serving pre-edit facts. Compile derives everything from live source on every run, so a poisoned or stale store can never reach `trails.lock`, with or without `--force`.
- [`a89d469`](https://github.com/outfitter-dev/trails/commit/a89d4696aa78f3dda9394c14665ab3ea8c0f313c): Add the lock round-trip invariant gate (TRL-1200): `trails release smoke --check lock-roundtrip` discovers every committed `trails.lock`, recompiles each against a cold per-user store in a temporary state home, and asserts `validate` is green and the recompiled lock is byte-identical to the committed one. Failure output names the diverging section and the `trails compile` command that fixes it — hand-editing a lock is never the remediation. Wired into `bun run check` and the CI Governance job via `bun run lock:roundtrip`.
- [`b1fbe57`](https://github.com/outfitter-dev/trails/commit/b1fbe574e6f44d1fecb5e3a000270955c0a77b7b): Publish Bun-validated package tarballs through an npm trusted-publishing adapter
  binding, add exact repository metadata for each public workspace package, and
  correct the native Bun release descriptor to its pack-only runtime boundary.
- [`35cbe28`](https://github.com/outfitter-dev/trails/commit/35cbe289db46539b3689dbf6cf8ab0e5d9a1b09c): Found `@ontrails/source` as the shared source-code AST kernel for parsing,
  walking, locations, edits, literals, and generic Trails syntax recognition.
  Warden, Regrade, Wayfinder, and the Trails operator now import those shared
  mechanics from `@ontrails/source`; the legacy Warden AST route is removed by the
  stacked hard cutover.
- [`113aed6`](https://github.com/outfitter-dev/trails/commit/113aed62d20041e35b0cf9d6c1b1a18df4b88f57): Rename the dependency-light observability owner from `@ontrails/observe` to
  `@ontrails/observability` as a pre-v1 hard cut. Update dependent packages,
  documentation, package discovery, and the governed Regrade route; no
  compatibility package or old import route is retained.
- [`0938e7b`](https://github.com/outfitter-dev/trails/commit/0938e7badc0c5470d194139d642b673658d099e0): Fold the removed `@ontrails/tracing` package into the truthful existing
  owners: intrinsic trace contracts remain in core, developer-state tooling now
  lives at `@ontrails/observability/dev`, and the dependency-light OTel adapter
  lives at `@ontrails/observability/otel`. There is intentionally no root-package
  compatibility redirect because the former root had more than one owner.
- [`10f2492`](https://github.com/outfitter-dev/trails/commit/10f24928d3bc9d995abf7aa261ecf515c295855d): Own the `wayfind.outline` implementation in the Trails operator app while preserving the existing `trails wayfind file <file> --outline` CLI and MCP composition behavior, and document `@ontrails/source` as the operator's live-source analysis kernel.
- [`35e5fed`](https://github.com/outfitter-dev/trails/commit/35e5fedd228e498783f479f0dd502e2f3ec772b8): Fold the Wayfinder graph-read catalog into `@ontrails/topography`. Wayfind
  remains the product, trail-id, CLI, and MCP brand, but there is no longer an
  `@ontrails/wayfinder` package to install or import. Programmatic consumers
  should move imports such as `wayfinderTopo`, `wayfindOverviewTrail`,
  `loadWayfinderArtifacts`, and the Wayfinder filter/provenance types to
  `@ontrails/topography`.

  Expose that package move as a governed Regrade transition so exact
  `@ontrails/wayfinder` imports can move safely while product vocabulary and near
  routes remain unchanged for review. Regrade routes package manifests through
  structured review instead of rewriting dependency keys as plain text.

  The Trails operator now reads all `wayfind.*` query trails and artifact helpers
  from `@ontrails/topography` while preserving the existing CLI/MCP schemas,
  route IDs, output shapes, and internal trail visibility.

- [`3a65ae3`](https://github.com/outfitter-dev/trails/commit/3a65ae363e05b7589f4a9876da4346886353b48c): Rename the durable graph substrate package from `@ontrails/topographer` to
  `@ontrails/topography` after folding Wayfind graph queries into that owner.

  Update imports to `@ontrails/topography` or
  `@ontrails/topography/backend-support`. The pre-1.0 cutover does not ship a
  compatibility package. TopoGraph, lock, topo-store, semantic diff, and Wayfind
  APIs keep their existing contracts, and the `trails wayfind` CLI and MCP names
  remain unchanged.

  The governed package-route transition moves legacy `@ontrails/wayfinder`
  imports directly to `@ontrails/topography`; it does not emit the retired
  intermediate `@ontrails/topographer` route.

- [`f1bd093`](https://github.com/outfitter-dev/trails/commit/f1bd09395fcf81db0bcb8657030288877c2e26e6): Recognize conditional, aliased, and parenthesized Result provenance while invalidating provenance after reassignment across the implementation-return and redundant-error-wrap rules.
- [`e5edace`](https://github.com/outfitter-dev/trails/commit/e5edace60281c76157512acc6e1446c8415633ba): Make Regrade history hashes stable across report serialization and preserve
  pre-apply occurrence evidence alongside truthful completion counts and a
  freshly scanned post-apply completion report for replay detection. Existing
  plans and history stamped with the earlier hash serializer remain valid.
- [`4030698`](https://github.com/outfitter-dev/trails/commit/40306984467625844564f0f84156530d7118a79c): Keep structured input on nested child commands from being reinterpreted as a
  bare child-name positional fallback, while preserving schema-authored
  `inputJson` flags as ordinary trail input, including through the public Trails
  CLI. Optional numeric flags now consume negative values with Commander's own
  parsing semantics, and variadic flags consume every following value, before
  nested command routing is resolved.
- [`8a1ac00`](https://github.com/outfitter-dev/trails/commit/8a1ac00b5d789be41ca6e464358c96b01e442bf4): Govern the exact `@ontrails/warden/ast` to `@ontrails/source` package route
  transition for Regrade string-literal and module-specifier rewrites exposed
  through the Trails CLI and MCP tools. Safe rewrites now require the owning
  manifest to already declare the target package; otherwise Regrade preserves the
  occurrence with dependency repair guidance. Invalid manifests remain unchanged
  and produce structured repair guidance that names the owning manifest. Explicit
  preserve rules remain no-ops before dependency validation, and dotted or
  subpath-like near routes remain deferred instead of becoming invented imports.
- [`504881d`](https://github.com/outfitter-dev/trails/commit/504881df0d15ac92c3234be068c9e1930e1ffddf): Require release checks to prove an exact governed Regrade route, or an explicit
  classified multi-owner fold, whenever a public `@ontrails/*` package disappears
  from the publishable workspace inventory.
- [`872a815`](https://github.com/outfitter-dev/trails/commit/872a815243cae63fae5b16022f102d125bc78ac5): Require strict registry checks to prove exact-version consumer availability instead of trusting package access or dist-tags alone.
- [`31f9d80`](https://github.com/outfitter-dev/trails/commit/31f9d8021715aff6a1d72ca3f4878a73efd75fec): Validate every current changeset's package names against the workspace during release checks, including unchanged files and retained prerelease changesets. Report the changeset path and unknown package before stale references can break version calculation on main.
- [`76a95cd`](https://github.com/outfitter-dev/trails/commit/76a95cdb573d72ef05925250a3fbd8cd297c25c1): Derive generated release PR label baselines from the release PR base ref instead of the already-versioned checkout, so a beta.N → beta.N+1 generated release PR receives its `release:*` label automatically and workflow reruns preserve all three generated label families.
- [`822b403`](https://github.com/outfitter-dev/trails/commit/822b40375cc2947f0824d5f4e291b370b5062866): Ship deterministic macOS and Linux CLI bundles for the GitHub release and hand published releases to the Outfitter Homebrew tap through a reviewable formula PR.
- [`2dd9cda`](https://github.com/outfitter-dev/trails/commit/2dd9cdaac251378bda9e9600653ffc9b9defeaa2): Promote ADR-0043 (Layer Evolution) from draft to accepted, amend it on 2026-05-04 to remove the briefly proposed `Middleware` split, and publish the Layer Evolution Migration Guide at `docs/migration/layer-evolution.md`.

  Documentation-only change capturing the post-implementation state of the layer-evolution work shipped across TRL-471 through TRL-476: typed `Layer` primitive with optional `input` schema, three attachment scopes (trail, surface, topo), CLI/MCP/HTTP surface projection of layer inputs, removal of `authLayer`, `autoIterateLayer`, and `dateShortcutsLayer`, and warden coaching via `no-legacy-layer-imports` (error). The migration guide is the durable countermeasure to the vocabulary churn flagged in ADR-0043's tradeoffs.

- [`ed7f6f6`](https://github.com/outfitter-dev/trails/commit/ed7f6f631f9a0ec2dd5437ac28469b2be60efc49): Expand topo-store and survey trail detail records with resolved TopoGraph contract facts for blind-agent review.
- [`fb10112`](https://github.com/outfitter-dev/trails/commit/fb10112eb3a6f2092871e451a39d1bd1f339c7f8): Polish Warden guidance projection by preserving labels in plain-text doc links
  and reusing the shared diagnostic schema from the Trails CLI wrapper.
- [`7a1d4a9`](https://github.com/outfitter-dev/trails/commit/7a1d4a904d05b1ccd46af01fdab389cb2ab10a3d): Rename the public resolved graph API from `SurfaceMap` to `TopoGraph`, including
  the derive, hash, diff, and current graph artifact I/O helpers.
- [`84f595a`](https://github.com/outfitter-dev/trails/commit/84f595afe4bc0c8c3d07f99d5d7682676fa119d1): Add lock v3 manifest and `topo.lock` I/O. `trails.lock` now reads as a compact v3 manifest that points at the serialized TopoGraph artifact, and legacy v2/hash-only lock inputs fail with a regenerate instruction.
- [`d2cb9ba`](https://github.com/outfitter-dev/trails/commit/d2cb9ba3672cb224b5df7ecf363bbe5e5d77bff4): Rename topo-store export artifacts from surface-era names to TopoGraph names. The `topo_exports` table now stores `topo_graph`, `topo_graph_hash`, and `lock_manifest`, and backend-support export records expose `topoGraphJson`, `topoGraphHash`, and `lockManifestJson`.
- [`653d1fc`](https://github.com/outfitter-dev/trails/commit/653d1fc27243164d43b16e50c7d6fb83a5faea8e): Add a top-level `trails diff` command and extend TopoGraph diffs with version, marker, lifecycle status, support set, and force-event audit details.
- [`2e76288`](https://github.com/outfitter-dev/trails/commit/2e76288ab0ba13afb5e648e90d6ecb54133e88ed): Add graph-only force event projection for forced compile break acceptance and block unforced breaking topo changes.
- [`52e4e8f`](https://github.com/outfitter-dev/trails/commit/52e4e8f7d6b3f483889c37208bf63d34188cb7ee): Add the `@ontrails/trails` CLI package and core framework command scripts to newly scaffolded projects.
- [`58be821`](https://github.com/outfitter-dev/trails/commit/58be82153a310083b69947f7be50ad4d296a432a): Generated projects now pin `@ontrails/*` packages to the exact scaffolded
  package version instead of emitting caret prerelease ranges.
- [`da7cbcb`](https://github.com/outfitter-dev/trails/commit/da7cbcbd2d61f601d78e4fa6254c5daac3f4bf5c): Generated projects now include a minimal `.trails/scaffold.json` provenance
  breadcrumb recording the scaffold schema version, package version, starter
  template, and generation timestamp.
- [`fc00aeb`](https://github.com/outfitter-dev/trails/commit/fc00aebf67e968525b53a1719675af3e57586546): Add adapter target conformance metadata and scaffold extracted HTTP adapters through `trails create adapter`.
- [`ea8a8a4`](https://github.com/outfitter-dev/trails/commit/ea8a8a46ffec302b6773f344ee82dc190188da82): Teach published app workflows to compile through an explicit narrow local
  permit, teach generated workspaces to run with the matching scope, and teach
  generated entity CLI apps to invoke protected starter writes with their scoped
  permit through the resolved CLI entry path.
- [`f757cd7`](https://github.com/outfitter-dev/trails/commit/f757cd79635eb19ac67c496a6f2b34397d9a91c8): Publish Regrade's downstream report and AST rewrite APIs, and expose a dry-run
  by default `trails regrade` operator command with explicit apply mode.
- [`1c975c3`](https://github.com/outfitter-dev/trails/commit/1c975c3e969d1aa999c6c2474ce72ecfb52e7c65): Define the Warden fix-metadata contract (`WardenFix`, `WardenFixCapability`, `WardenFixClass`, `WardenFixSafety`, `WardenFixEdit`) with optional `fix` metadata on diagnostics and rule metadata, projected through the guide, manifest, markdown, and agent guidance. Export `wardenFixClasses`/`wardenFixSafeties` value arrays and surface the rule `fix` capability in the `warden.guide` trail output schema. Dormant until a rule declares it.
- [`d5d518e`](https://github.com/outfitter-dev/trails/commit/d5d518e165f106b408b00187e9165359bedf5db3): Add `warden --fix` to apply safe source fixes. The executor applies only `safety: 'safe'` edits last-to-first, re-reading and rewriting affected files, while review-required, edit-less, and topo diagnostics stay reported but unapplied. The report surfaces applied, changed-file, and skipped counts.

  Expose `fix` through the Trails app wrapper and mark the `warden` trail as write intent with explicit public access because `fix: true` mutates source files while the local governance command remains directly runnable.

- [`678cb1c`](https://github.com/outfitter-dev/trails/commit/678cb1c6f49ee0e12615f9dbf757672df49bdcdd): Expose the shared adapter readiness engine through Warden's opt-in
  `--adapter-check` diagnostics and the local `trails adapter check` authoring
  workflow.
- [`4c0041c`](https://github.com/outfitter-dev/trails/commit/4c0041c1387a3bdf77511928919350eb04fa2ef9): Expose `wayfind.errors` and `wayfind.adapters` as read-only direct tools on the Trails operator MCP surface.
- [`4cca012`](https://github.com/outfitter-dev/trails/commit/4cca01275a739a53e5cc5f3586789825d375d2f4): Add the `wayfind.errors` graph-read trail and expose it through the Trails CLI for local error-fact inspection.
- [`708b861`](https://github.com/outfitter-dev/trails/commit/708b86104dea5bf13d076c20e18019f525485136): Expose `wayfind.adapters` over adapter-kit fact reports and add it to the Trails operator CLI Wayfinder surface.
- [`b6579b8`](https://github.com/outfitter-dev/trails/commit/b6579b8a147d8db4ecde71cdb2e7a46b8043690e): Expose selected Wayfinder graph-read queries through the local `trails wayfind` CLI command group for dogfooding saved topo artifacts.
- [`52e15bc`](https://github.com/outfitter-dev/trails/commit/52e15bc0bee81c247fcc60389c8f7abe881da13d): Repair fresh app loading so mirrored workspace modules can resolve first-party workspace packages and their installed package dependencies from the mirror.
- [`d4ec336`](https://github.com/outfitter-dev/trails/commit/d4ec336802e82ccf2670f833c4dcc698f3ec8e86): Add a repo-level Wayfinder dogfood smoke command that exercises the local
  Trails CLI against exported operator topo artifacts.
- [`0d1472a`](https://github.com/outfitter-dev/trails/commit/0d1472aa80c03003c9378ca1dd067a81c04018d6): Expose release rules config helpers from `@ontrails/trails/release` so
  projects can compose release policy into `trails.config.ts`.
- [`8f681ae`](https://github.com/outfitter-dev/trails/commit/8f681ae9ea67d57ffba90357e0884868529b7e92): Move release rule evaluation into the Trails app package and export the
  release check and public trail contract fact helpers from
  `@ontrails/trails/release`.
- [`9e77ae1`](https://github.com/outfitter-dev/trails/commit/9e77ae1965f18583c8e5f9a2f8264c9756404d2c): Expose release rule evaluation through the `trails release check` command and
  the Trails MCP operator surface, with JSON output available through the shared
  CLI output mode.
- [`fd676c4`](https://github.com/outfitter-dev/trails/commit/fd676c484260fd6e2e6e5397e80576669a7a3ae6): Expose the native Bun release binding from `@ontrails/trails/release` and keep publish and registry scripts as compatibility wrappers.
- [`0ccb3e5`](https://github.com/outfitter-dev/trails/commit/0ccb3e5eb7ef12238ad61028456e8cedbf50fca8): Add `release.smoke` as the public Trails release confidence surface for packed artifact and Wayfinder dogfood checks.
- [`7c037a0`](https://github.com/outfitter-dev/trails/commit/7c037a0666c559cf0cab43013c8f0a6ffa32e783): Allow `trails release check` to pass as a no-op in generated single-package apps
  that do not declare package workspaces.
- [`cdee4d0`](https://github.com/outfitter-dev/trails/commit/cdee4d0721fb8e08883447036ec8e8b29266ac28): Emit formatter-clean fresh scaffold files so generated apps pass their own
  `format:check` script before any manual cleanup.
- [`dac49c2`](https://github.com/outfitter-dev/trails/commit/dac49c226b6f5ab5343bd63cc92963710d3f5073): Restore caller-facing direct input for `trails run` so positional JSON,
  `--input-json`, and `--input` payloads map to the target trail input unless
  callers explicitly use the `input` wrapper for control-field collisions.
- [`9bcf34e`](https://github.com/outfitter-dev/trails/commit/9bcf34e53e0c7a40f4ebb78be7f47ac22421ff25): Add trail-owned CLI command projection metadata and serialize resolved command
  route facts for downstream tools.
- [`f7d97fc`](https://github.com/outfitter-dev/trails/commit/f7d97fca59e56ff09d991752526fd928bc16f8f6): Expose resolved CLI command routes through schema helpers, the Trails operator
  schema command, and Wayfinder trail contract output.
- [`59d10da`](https://github.com/outfitter-dev/trails/commit/59d10da59dde304141736ef883d4257cc97f017c): Dogfood CLI command route aliases through the Trails operator, saved Topographer artifacts, and Wayfinder contract inspection.
- [`619cb15`](https://github.com/outfitter-dev/trails/commit/619cb15085059b9d3af57b1cd56bfd1e205d48f9): Add a Warden rule (`no-destructured-compose`) that coaches trail blazes to call `ctx.compose(...)` directly instead of destructuring `compose` from the context.

  Keep the generated `create` trail on the direct `ctx.compose(...)` shape so framework-authored trails follow the same composition guidance.

- [`8ddf5ff`](https://github.com/outfitter-dev/trails/commit/8ddf5ff71a3955a540b450f9312b8caf58fa735f): Extend `runWarden` into the shared Warden orchestration entrypoint with effective config resolution, depth/fail thresholds, rule facets, and multi-topo report metadata.

  Adapt the built-in `trails warden` wrapper to consume the readonly Warden report diagnostics contract without weakening its output schema.

- [`df13faf`](https://github.com/outfitter-dev/trails/commit/df13faf0c2cb55804bdfeb65abcea1570efb4c61): Tighten Wayfinder navigation review findings: carry adapter filters into included adapter facts, keep live-source outline off the operator MCP surface until host-root binding exists, make unknown MCP resources protocol errors, route secondary Wayfinder graph populations through unified flags, and keep undeclared string `ctx.compose()` calls as Warden errors.
- [`f67cd2a`](https://github.com/outfitter-dev/trails/commit/f67cd2aa48ce59f4dc444de5db54be6493f226ab): Document Wayfinder as a real graph-read query catalog instead of a shell-only
  package, including MCP exposure guidance, agent skill guidance, and release
  notes for the v0 catalog and its deferred non-goals.

## 1.0.0-beta.50

### Patch Changes

- [`533f1f9`](https://github.com/outfitter-dev/trails/commit/533f1f9318e7e81feba7ff52096472598577c723): Render concrete release versions in Homebrew formula URLs without a redundant explicit version declaration.

## 1.0.0-beta.49

### Patch Changes

- [`822b403`](https://github.com/outfitter-dev/trails/commit/822b40375cc2947f0824d5f4e291b370b5062866): Ship deterministic macOS and Linux CLI bundles for the GitHub release and hand published releases to the Outfitter Homebrew tap through a reviewable formula PR.

## 1.0.0-beta.48

### Patch Changes

- [`d8a2e7a`](https://github.com/outfitter-dev/trails/commit/d8a2e7a3e89ac06c1f594ef845ea18acaf58ea64): Preserve governed conversion provenance when Regrade appends a run to an existing v3 receipt.
- [`7cca56b`](https://github.com/outfitter-dev/trails/commit/7cca56bdf3802826f2d4d338ee490d261cb8e52b): Keep ordinary source pull request labels out of generated release policy by requiring the canonical `changeset-release/main` head route during release PR discovery.

## 1.0.0-beta.47

### Minor Changes

- [`90d394c`](https://github.com/outfitter-dev/trails/commit/90d394c005fdf6b898ba7052d0b56755af0f4954): Derive nested worktree, repository, and submodule collection boundaries in the
  shared Source walker. Regrade and Warden now observe one directly targeted
  working tree per run, and Regrade audit summaries expose boundary skip counts.

## 1.0.0-beta.46

### Minor Changes

- [`701ab85`](https://github.com/outfitter-dev/trails/commit/701ab85bd237e5fcf03725c56b70adb3612d6c15): Reuse fresh Regrade apply preflight evaluations without persisting cache state or weakening completion scans.
- [`c83d0b6`](https://github.com/outfitter-dev/trails/commit/c83d0b67ac928af1b44c1f2d2c4b36aa09a24a70): Inventory parser-native source comments and TSDoc as exact review-only entries
  for governed classified vocabulary transitions across CLI, MCP, and audit.
- [`93757ba`](https://github.com/outfitter-dev/trails/commit/93757ba102ae7ba8d9a7a6c17f119cda47d342a7): Expose ordered Regrade lifecycle phases and wall-clock timings across CLI and
  MCP completion results, with concise human CLI progress isolated on stderr.
  Keep topo-scoped JSON and JSONL environment selectors effective when the
  operator does not explicitly choose an output mode.
- [`fb0ba0a`](https://github.com/outfitter-dev/trails/commit/fb0ba0ab706bbdce470123e9a6fb2ef9f1822806): Convert the eight committed governed Regrade histories to canonical v3 receipts and remove the temporary schema-v2 compatibility path after migration.
- [`9a8b6e4`](https://github.com/outfitter-dev/trails/commit/9a8b6e4af394c76c11e6d0007e0f5f94d0be2cb3): Persist Regrade lifecycle runs as canonical v3 receipts with exact Git blob evidence and authored field provenance, and validate their compact classified-form projection independently in Warden.

### Patch Changes

- [`768cc79`](https://github.com/outfitter-dev/trails/commit/768cc79ca10947b8808b376e281e1a81131b4acc): Close missed projection vocabulary residue in Regrade internals and public
  error-rendering guidance, and keep lifecycle-ambiguous governed identifiers in
  the Warden review inventory instead of assigning them an unsafe automatic
  target.

## 1.0.0-beta.45

### Patch Changes

- [`f1bd093`](https://github.com/outfitter-dev/trails/commit/f1bd09395fcf81db0bcb8657030288877c2e26e6): Recognize conditional, aliased, and parenthesized Result provenance while invalidating provenance after reassignment across the implementation-return and redundant-error-wrap rules.
- [`872a815`](https://github.com/outfitter-dev/trails/commit/872a815243cae63fae5b16022f102d125bc78ac5): Require strict registry checks to prove exact-version consumer availability instead of trusting package access or dist-tags alone.

## 1.0.0-beta.44

### Patch Changes

- [`b1fbe57`](https://github.com/outfitter-dev/trails/commit/b1fbe574e6f44d1fecb5e3a000270955c0a77b7b): Publish Bun-validated package tarballs through an npm trusted-publishing adapter
  binding, add exact repository metadata for each public workspace package, and
  correct the native Bun release descriptor to its pack-only runtime boundary.

## 1.0.0-beta.43

### Minor Changes

- [`4fb20a6`](https://github.com/outfitter-dev/trails/commit/4fb20a68e1ed98972d99fed8b2df96bfa6804bd3): Derive deterministic, provenance-bearing vocabulary plan proposals from a minimal `from`/`to` seed, including morphology, public and compound identifier review, filename and reference-closure candidates, namespace census, and validated live-topo API preserves. Classified governed transitions retain their registry identity while routing every governed form to review instead of inventing a single safe successor.
- [`d3215b0`](https://github.com/outfitter-dev/trails/commit/d3215b0966f13af2a72ece9adbcc2c68c70f81b6): Add governed file renames to vocabulary Regrade plans, with move-first derived reference closure and persisted policy-aware evidence across CLI and MCP.
- [`5a7d22a`](https://github.com/outfitter-dev/trails/commit/5a7d22ab9d674f86b28758f23c3e94a17efb5be1): Add three-tier vocabulary migration scope. Protected historical paths remain
  scanned and counted as `historical-by-policy` without being rewritten, while
  reports expose scope-tier totals and census-expected teaching-surface coverage
  through equivalent CLI and MCP plan schemas. Applied vocabulary occurrences
  remain auditable in history with an `applied` verdict, while policy-only
  evidence does not make an active plan stale merely by being recorded.
- [`88a6a62`](https://github.com/outfitter-dev/trails/commit/88a6a62a9e9e230ca6d368fa78dc3ece6c816204): Complete the v1 classification-first cutover from projection/project vocabulary
  to derive/derived for contract-owned fact production and render/rendered for
  surface presentation. Public type, helper, rule, relation, and report names move
  without compatibility aliases; ordinary repository/project nouns remain
  explicit preserves or structured review inventory.
- [`9f0842e`](https://github.com/outfitter-dev/trails/commit/9f0842ee9d7c7155d86a4fd023760ac0a5636f5d): Retire the temporary root vocabulary-cutover toolchain now that Regrade owns
  structured migration plans, safe rewrites, classification, census, CLI/MCP
  reports, and immutable history. Remove the obsolete source exemptions so
  Oxlint and Warden enforce the durable transition contract directly, and add a
  history-driven Regrade audit surface for current-tree regression checks.
- [`bd1bd96`](https://github.com/outfitter-dev/trails/commit/bd1bd96b90cd8b55f73061e4078a14cd75bed745): Require committed Regrade provenance for governed vocabulary transitions.

  Applied governed plans now expose deterministic transition, plan, source,
  safe-apply, and review-follow-up evidence through history results. Warden loads
  committed history into project context, cites it for reintroduced symbols, and
  rejects invalid or missing provenance for transitions that require Regrade in
  the workspace that owns the governed registry, without making downstream apps
  prove the framework's own migrations.
  Portable validation accepts the authoritative numeric file-rename counters
  persisted by Regrade history.

### Patch Changes

- [`742387e`](https://github.com/outfitter-dev/trails/commit/742387ea27e1f9fb9490147b871ae8c5a59903ae): Allow release checks to recognize changeset edits that only remove release rows
  for packages absent from the live workspace while rejecting any additional
  changes hidden beside that cleanup.
- [`18a14e2`](https://github.com/outfitter-dev/trails/commit/18a14e220728be7108f3fe2864455c52305aef9f): Finish the v1 vocabulary reset cleanup by retaining the facet guard, adding a
  durable TopoGraph artifact-family guard, teaching the live lexicon directly in
  agent guidance, and replacing completed reset-family placeholders in public
  Regrade examples and CLI schema help.
- [`113aed6`](https://github.com/outfitter-dev/trails/commit/113aed62d20041e35b0cf9d6c1b1a18df4b88f57): Rename the dependency-light observability owner from `@ontrails/observe` to
  `@ontrails/observability` as a pre-v1 hard cut. Update dependent packages,
  documentation, package discovery, and the governed Regrade route; no
  compatibility package or old import route is retained.
- [`0938e7b`](https://github.com/outfitter-dev/trails/commit/0938e7badc0c5470d194139d642b673658d099e0): Fold the removed `@ontrails/tracing` package into the truthful existing
  owners: intrinsic trace contracts remain in core, developer-state tooling now
  lives at `@ontrails/observability/dev`, and the dependency-light OTel adapter
  lives at `@ontrails/observability/otel`. There is intentionally no root-package
  compatibility redirect because the former root had more than one owner.
- [`504881d`](https://github.com/outfitter-dev/trails/commit/504881df0d15ac92c3234be068c9e1930e1ffddf): Require release checks to prove an exact governed Regrade route, or an explicit
  classified multi-owner fold, whenever a public `@ontrails/*` package disappears
  from the publishable workspace inventory.

## 1.0.0-beta.42

## 1.0.0-beta.41

### Patch Changes

- [`19406e0`](https://github.com/outfitter-dev/trails/commit/19406e06f825c5ba4460b153eaf2ade721a749d7): Classify unauthenticated scoped-package dist-tag fallbacks as first publications after npm has already reported the package missing, and preserve registry probe details in release-policy blockers.

## 1.0.0-beta.40

### Minor Changes

- [`5adb995`](https://github.com/outfitter-dev/trails/commit/5adb99551c2dda6190d46cce7f60bb08d63c99aa): Complete the v1 hard cutover from the authored `blaze` field to
  `implementation` across trail contracts, surface projections, tests, examples,
  and public source-analysis helpers. Existing applications must rename authored
  trail behavior fields and direct trail-object access before upgrading.
- [`6712075`](https://github.com/outfitter-dev/trails/commit/67120754df3f614c7f4dd98be1fa0ba9d69b7765): Complete the v1 hard cutover from the `contour` domain-object declaration
  vocabulary to `entity` across contracts, topo facts, store helpers, Warden,
  Wayfinder, operator surfaces, examples, and generated locks. Existing
  applications must rename contour APIs, run `trails dev reset --yes` to discard
  pre-cutover local Topographer snapshots, and then recompile committed
  `trails.lock` artifacts before upgrading. Those derived snapshots are
  intentionally not read through a compatibility layer.
  The entity-shaped wire contract advances `TopoGraph` and split lock manifests
  from schema version 3 to 4; old split artifacts fail with regeneration guidance,
  while the canonical root `trails.lock` remains schema version 5.
  Wayfinder reports those stale rows as topo-store drift while keeping current
  committed lock facts available for inspection.

### Patch Changes

- [`4def007`](https://github.com/outfitter-dev/trails/commit/4def007a53c42881fba1d958a67f0c05f417e811): Move adapter source export scanning into adapter-kit and have `create.adapter`
  consume the shared helper.
- [`78575d5`](https://github.com/outfitter-dev/trails/commit/78575d5193242053b4dc1f4fa6150b94bacaff44): Discover owner-package subpath adapter subjects in shared adapter checks and
  enable `trails create adapter --placement subpath` to generate immediately
  checkable owner subpaths.
- [`35cbe28`](https://github.com/outfitter-dev/trails/commit/35cbe289db46539b3689dbf6cf8ab0e5d9a1b09c): Found `@ontrails/source` as the shared source-code AST kernel for parsing,
  walking, locations, edits, literals, and generic Trails syntax recognition.
  Warden, Regrade, Wayfinder, and the Trails operator now import those shared
  mechanics from `@ontrails/source`; the legacy Warden AST route is removed by the
  stacked hard cutover.
- [`10f2492`](https://github.com/outfitter-dev/trails/commit/10f24928d3bc9d995abf7aa261ecf515c295855d): Own the `wayfind.outline` implementation in the Trails operator app while preserving the existing `trails wayfind file <file> --outline` CLI and MCP composition behavior, and document `@ontrails/source` as the operator's live-source analysis kernel.
- [`35e5fed`](https://github.com/outfitter-dev/trails/commit/35e5fedd228e498783f479f0dd502e2f3ec772b8): Fold the Wayfinder graph-read catalog into `@ontrails/topography`. Wayfind
  remains the product, trail-id, CLI, and MCP brand, but there is no longer an
  `@ontrails/wayfinder` package to install or import. Programmatic consumers
  should move imports such as `wayfinderTopo`, `wayfindOverviewTrail`,
  `loadWayfinderArtifacts`, and the Wayfinder filter/provenance types to
  `@ontrails/topography`.

  Expose that package move as a governed Regrade transition so exact
  `@ontrails/wayfinder` imports can move safely while product vocabulary and near
  routes remain unchanged for review. Regrade routes package manifests through
  structured review instead of rewriting dependency keys as plain text.

  The Trails operator now reads all `wayfind.*` query trails and artifact helpers
  from `@ontrails/topography` while preserving the existing CLI/MCP schemas,
  route IDs, output shapes, and internal trail visibility.

- [`3a65ae3`](https://github.com/outfitter-dev/trails/commit/3a65ae363e05b7589f4a9876da4346886353b48c): Rename the durable graph substrate package from `@ontrails/topographer` to
  `@ontrails/topography` after folding Wayfind graph queries into that owner.

  Update imports to `@ontrails/topography` or
  `@ontrails/topography/backend-support`. The pre-1.0 cutover does not ship a
  compatibility package. TopoGraph, lock, topo-store, semantic diff, and Wayfind
  APIs keep their existing contracts, and the `trails wayfind` CLI and MCP names
  remain unchanged.

  The governed package-route transition moves legacy `@ontrails/wayfinder`
  imports directly to `@ontrails/topography`; it does not emit the retired
  intermediate `@ontrails/topographer` route.

- [`e5edace`](https://github.com/outfitter-dev/trails/commit/e5edace60281c76157512acc6e1446c8415633ba): Make Regrade history hashes stable across report serialization and preserve
  pre-apply occurrence evidence alongside truthful completion counts and a
  freshly scanned post-apply completion report for replay detection. Existing
  plans and history stamped with the earlier hash serializer remain valid.
- [`4030698`](https://github.com/outfitter-dev/trails/commit/40306984467625844564f0f84156530d7118a79c): Keep structured input on nested child commands from being reinterpreted as a
  bare child-name positional fallback, while preserving schema-authored
  `inputJson` flags as ordinary trail input, including through the public Trails
  CLI. Optional numeric flags now consume negative values with Commander's own
  parsing semantics, and variadic flags consume every following value, before
  nested command routing is resolved.
- [`8a1ac00`](https://github.com/outfitter-dev/trails/commit/8a1ac00b5d789be41ca6e464358c96b01e442bf4): Govern the exact `@ontrails/warden/ast` to `@ontrails/source` package route
  transition for Regrade string-literal and module-specifier rewrites exposed
  through the Trails CLI and MCP tools. Safe rewrites now require the owning
  manifest to already declare the target package; otherwise Regrade preserves the
  occurrence with dependency repair guidance. Invalid manifests remain unchanged
  and produce structured repair guidance that names the owning manifest. Explicit
  preserve rules remain no-ops before dependency validation, and dotted or
  subpath-like near routes remain deferred instead of becoming invented imports.

## 1.0.0-beta.39

### Minor Changes

- [`9518f5c`](https://github.com/outfitter-dev/trails/commit/9518f5cc892a87273a3bfdaa0d7319f98004ecb8): `trails regrade adjust <transition>` pulls a graduated transition back from consolidated history into an active plan minus the run ledger, preserving the stable transition id so subsequent applies append to the same history spine. Plan re-derivation (`regrade plan`) now carries `transitionId` forward from an existing active plan.
- [`714939d`](https://github.com/outfitter-dev/trails/commit/714939d6ec143c55a1aba55b65bd11a8a2bfbf1e): Stacked/phased regrades ride the primary tooling: class-mode Regrade plans accept `include` path globs so one transition can be applied in scoped parts that all append to the same consolidated history, and an authored `--name` keys multi-class transitions to a clean transition-name filename instead of concatenated class ids.
- [`65b362f`](https://github.com/outfitter-dev/trails/commit/65b362f65fa2a75e2121d1a8b31882d52fa0376b): Regrade history consolidates per transition, append-only: `regrade apply` appends a run entry stamped `{ planContentHash, lockHashAtRun }` to `.trails/regrade/history/<transition>.json` instead of overwriting lockhash-named files, identical re-runs are recognized as replays, the artifact carries a stable internal transition `id`, and `regrade check <transition>` verifies each recorded run at its own stamped lock. The report `history.status` union widens to `applied | checked | replay`.
- [`7c05376`](https://github.com/outfitter-dev/trails/commit/7c05376a4ee2a66ef477d8f165205bf2fbbdc37f): `trails compile` and `trails validate` now collect adapter overlay overlays from the app module's `trailsOverlays` export and embed the validated facts as `overlays.<namespace>` in `trails.lock`, threading the registrations through every derivation site so compiled and freshly derived graphs stay hash-identical.
- [`adf6419`](https://github.com/outfitter-dev/trails/commit/adf64191ea9e458d7405465ab6fa96ca72ab574c): Add `trails wayfind --overlay <namespace>`: a generic read of namespaced lock overlays (adapter-contributed facts) from saved artifacts, listing available namespaces on a miss — new fact families become inspectable with zero wayfinder edits.

### Patch Changes

- [`f42ca6e`](https://github.com/outfitter-dev/trails/commit/f42ca6e40b29155acec446e5bf44e52e014466bd): Hard cutover: the CLI consumes `cli` bindings from the app-authored surfaces overlay. Scalar bindings behave identically to the removed cliAliases (parity-tested) — the binding name splits on `.` into a transparent synonym command path for exactly one trail. List bindings arrive as command groups: each expanded member trail gets a group-prefixed route that dispatches the member trail with its identity preserved, and a singleton list stays a group. Expansion is fail-fast boundary validation: a scalar binding resolving to zero or multiple trails, or a group with an empty member union, is a `ValidationError` naming the binding. `DeriveTopoGraphOptions.cliAliases`, the `cliAliases`/`trailsCliAliases` app-module export convention, and the per-kind compile lift are deleted; `deriveCliCommands`/`createProgram` take `overlays` instead of `aliases`, and both topo-graph derivation pipelines expand the same bindings through one shared helper so runtime CLI routes and lock routes come from one semantic. A leftover legacy export is now a Warden error (`no-legacy-cli-alias-export`) naming the `surfaceOverlay({ cli: { ... } })` rewrite.

  This is a breaking API removal shipped under the lockstep beta patch convention (pre-1.0 hard-cutover posture, zero external adoption); the removed options have no deprecation window by design.

- [`bafde1f`](https://github.com/outfitter-dev/trails/commit/bafde1fc8172abb8d8617f69a3c7a70667626d10): Fresh derivations now collect app-module overlays through the shared channel compile uses. `@ontrails/adapter-kit` exports `resolveTrailsOverlays()`, the one reader of an app module's `trailsOverlays` export; the compile-path fresh app lease and Warden's fresh topo loading both go through it, making per-namespace drift asymmetry structurally impossible. Warden drift checks (`checkDrift` now accepts derive options carrying overlays) and the topo-aware rule context graph derive with the same overlays the committed lock embeds, so rules like `surface-overlay-coherence` fire on standard runs. Stale drift results name the drifted overlay namespaces (`DriftResult.driftedOverlayNamespaces`) and point at `trails compile` as the remediation.
- [`b077fb7`](https://github.com/outfitter-dev/trails/commit/b077fb7ba6d9724cac6f0e59bc3fec9aec28984c): Add the export-restructure Regrade class family (TRL-1210). `export-restructure:cli-aliases` inverts legacy `cliAliases`/`trailsCliAliases` exports into `surfaceOverlay({ cli })` bindings inside the module's `trailsOverlays` export — adding the `@ontrails/core` import, deleting the legacy export, and routing anything it cannot prove safe (computed keys, spreads, in-module `aliases:` references) to `needs-review` with the exact target shape named. `export-restructure:mcp-trailheads` projects call-site MCP trailhead maps into `surfaceOverlay({ mcp })` group bindings: it rewrites in place when the same module exports `trailsOverlays`, and otherwise emits a classified `needs-review` handoff naming the module-overlay target while the call-site map stays as the richer-metadata override-in-context. Warden's fix-class union grows to `'export-restructure' | 'term-rewrite'`, `no-legacy-cli-alias-export` now advertises the `export-restructure` class, and `loadWardenRegradeClasses` supersedes `loadWardenTermRewriteClasses` (still exported) as the full Warden-routed class loader. Class-mode Regrade also gains the full plan lifecycle: `trails regrade plan --type class --class-ids ...` writes a `.trails/regrade/<slug>.json` plan carrying class ids, scope, and intent, `regrade check` re-runs the dry run and gates on outstanding rewrites or review, and `regrade apply` applies and graduates the plan to `.trails/regrade/history/<slug>-<hash>.json` — the same plan → check → apply → history evidence trail vocabulary regrades already had, now available to structural transforms. The class family ships for downstream apps bridging the pre-1.0 gap, so pre-cutover alias exports and trailhead maps migrate mechanically instead of by hand.
- [`81373bc`](https://github.com/outfitter-dev/trails/commit/81373bc5e980bb06d56fb06af4f0986f72e318c7): Wave-2 MCP cutover to the app-authored `surfaces` overlay. The overlay's `mcp` bindings are now the authored, lockable default for the MCP surface: a list binding derives one grouped trailhead tool (member selection in `{ trail, input }`, member identity preserved in `{ trail, output }`, deterministic derived description), and a scalar binding derives an additional tool synonym whose MCP-safe name is published verbatim and must expand to exactly one trail. `deriveMcpTools`/`createServer` accept the new `overlays` option; `@ontrails/core` gains `expandMcpSurfaceBindings` and `deriveMcpTrailheadDescription`.

  The call-site `CreateServerOptions.trailheads` map survives as permanent override-in-context design, not a compatibility bridge: when both channels are present, the call-site map wins at runtime. Warden's new `trailhead-override-divergence` rule (warn) names both sides when a call-site map's binding names or member selectors diverge from the authored overlay default.

  Topographer now derives `graph.trailheads` from the overlay's `mcp` list bindings in both `deriveTopoGraph` and the store-side graph build, so trailhead facts flow from compiled locks into Wayfinder reads for the first time. The never-wired `DeriveTopoGraphOptions.trailheads` option and the `TopoGraphTrailheadDeclaration`/`TopoGraphTrailheadTrailSelector` types are removed — a beta-window hard cutover of an option no caller could reach; author the equivalent `mcp` list binding in `surfaceOverlay({ mcp })` instead.

- [`a0517ef`](https://github.com/outfitter-dev/trails/commit/a0517efa01014754b1dc307169b21ae71a6e3620): Fresh app loading now resolves extensionless relative imports the way Bun does at runtime, so runtime-valid apps stay operator-loadable (`trails compile`, `trails warden`, and every other fresh-load path). When a relative import cannot be resolved at all, the failure is an actionable `ValidationError` naming the importer file and specifier instead of an opaque redacted "Internal server error".
- [`a89d469`](https://github.com/outfitter-dev/trails/commit/a89d4696aa78f3dda9394c14665ab3ea8c0f313c): Make `trails compile` → `trails validate` round-trip deterministically (TRL-1191). The per-user topo store no longer reuses previously stored JSON Schema bytes by zod definition hash — that hash cannot see `.describe()` metadata or object field order, so a warm store could serve pre-edit schema values into a freshly compiled lock and make `validate` report it stale immediately. Every snapshot now regenerates schema JSON from the live Zod schema, the store's graph hash goes through the same shared `deriveStableHash` path as `deriveTopoGraphHash`, and the committed `trails.lock` omits the wallclock `generatedAt` field so recompiling unchanged sources yields a byte-identical lock. `TopoGraph.generatedAt` is now optional; locks written by earlier versions still parse.
- [`a89d469`](https://github.com/outfitter-dev/trails/commit/a89d4696aa78f3dda9394c14665ab3ea8c0f313c): Make the per-user topo store an honest cache (TRL-1196). Every snapshot now records a content fingerprint of the app source set (`topo_snapshots.source_fingerprint`, store schema v14), `trails compile` reports it in its output, and Wayfinder artifact loading compares it against a freshly derived fingerprint — a mismatch surfaces as a `topo-store-source-fingerprint-mismatch` stale reason instead of silently serving pre-edit facts. Compile derives everything from live source on every run, so a poisoned or stale store can never reach `trails.lock`, with or without `--force`.
- [`a89d469`](https://github.com/outfitter-dev/trails/commit/a89d4696aa78f3dda9394c14665ab3ea8c0f313c): Add the lock round-trip invariant gate (TRL-1200): `trails release smoke --check lock-roundtrip` discovers every committed `trails.lock`, recompiles each against a cold per-user store in a temporary state home, and asserts `validate` is green and the recompiled lock is byte-identical to the committed one. Failure output names the diverging section and the `trails compile` command that fixes it — hand-editing a lock is never the remediation. Wired into `bun run check` and the CI Governance job via `bun run lock:roundtrip`.

## 1.0.0-beta.38

## 1.0.0-beta.37

### Patch Changes

- [`09f15de`](https://github.com/outfitter-dev/trails/commit/09f15def8fcc8c28b0d604f436e6eeed46da8f37): Stage wide-net Regrade expansion candidates as structured plan review inventory with evidence, status, and pending counts.

## 1.0.0-beta.36

### Patch Changes

- [`6e63e48`](https://github.com/outfitter-dev/trails/commit/6e63e483617b84cb6868d0c4d58d5b5a8d3b9ed2): Complete the v1 grouped surface-entry vocabulary cutover from facet to trailhead, including Regrade dogfood support for governed string literal renames and composed AST rewrite application.
- [`26786a1`](https://github.com/outfitter-dev/trails/commit/26786a14acbe9ed03f69adbdac22968891e33df1): Persist vocabulary Regrade plan artifacts, expose plan/check/preview/apply flows across CLI and MCP, and write applied plan history for reviewed vocabulary migrations.

## 1.0.0-beta.35

## 1.0.0-beta.34

### Patch Changes

- [`d67558b`](https://github.com/outfitter-dev/trails/commit/d67558bea3bfa363ed57e0f4091b6eccbf2a7710): Run governed AST symbol renames from the registry-backed `trails regrade` command path, including MCP parity, while preserving derived live API forms.

## 1.0.0-beta.33

### Patch Changes

- [`04a6057`](https://github.com/outfitter-dev/trails/commit/04a6057502281fb81d1eb77df140d07181bfdd07): Clean generated release output by suppressing internal dependency cascade noise in package changelogs and rendering generated release PR and GitHub Release notes from the same Highlights, Changes, and Package Versions summary.
- [`0c40138`](https://github.com/outfitter-dev/trails/commit/0c40138efb962e779710daa172bdfd756d9d992f): Harden vocabulary regrades by deferring Markdown code contexts for review and
  exposing structured preserve rules through the Trails `regrade` command.
- [`7d65189`](https://github.com/outfitter-dev/trails/commit/7d65189cc33408755fe07a0b5679f1ed01123455): Expose derived live-API preserve inventory in vocabulary Regrade runs and have the Trails operator regrade surface derive current facet API preserves from live topo and MCP surface facts.
- [`04bb8a4`](https://github.com/outfitter-dev/trails/commit/04bb8a42af4ada51a74b1d8c83697db92035b5e9): Expose vocabulary Regrade occurrence dispositions and disposition summary counts alongside mechanical verdicts.

  Accept explicit preserve-rule dispositions through the `trails regrade` CLI/MCP contract.

## 1.0.0-beta.32

### Patch Changes

- f3c4fef: Export a shared `escapeRegExp` helper from core and migrate first-party callers off local copies.
- cb0a9d8: Export shared workspace package discovery helpers from core and migrate first-party discovery callers.
- 8db145e: Move activation report derivation into Topographer and keep the Trails app
  consuming the owner-held activation facts through a compatibility re-export.
- 8e2603c: Rename read-only topo helper exports from `build*` to `derive*`.
- 7a3a25f: Rename version lifecycle result paths from `file` to `filePath`.
- fe72b84: Fold remaining Regrade and Warden scan-target surfaces onto the shared path-scope vocabulary.
- Updated dependencies [3e5c0fc]
- Updated dependencies [f3c4fef]
- Updated dependencies [cb0a9d8]
- Updated dependencies [8db145e]
- Updated dependencies [2b819f4]
- Updated dependencies [21c6dda]
- Updated dependencies [860ef32]
- Updated dependencies [fe72b84]
  - @ontrails/adapter-kit@1.0.0-beta.32
  - @ontrails/core@1.0.0-beta.32
  - @ontrails/permits@1.0.0-beta.32
  - @ontrails/warden@1.0.0-beta.32
  - @ontrails/regrade@1.0.0-beta.32
  - @ontrails/topographer@1.0.0-beta.32
  - @ontrails/config@1.0.0-beta.32
  - @ontrails/cli@1.0.0-beta.32
  - @ontrails/commander@1.0.0-beta.32
  - @ontrails/http@1.0.0-beta.32
  - @ontrails/mcp@1.0.0-beta.32
  - @ontrails/observe@1.0.0-beta.32
  - @ontrails/tracing@1.0.0-beta.32
  - @ontrails/wayfinder@1.0.0-beta.32

## 1.0.0-beta.31

### Patch Changes

- e2f3d23: Default Regrade reports to actionable entries, add skip counts grouped by
  reason, and expose an `includeEntries` option for full report inventories.
- 9be2b7e: Load project-local Warden term-rewrite rules from the Regrade root so repo-owned
  migration classes can run through `trails regrade`.
- 47f782c: Add occurrence-level vocabulary regrade reports with plan, ledger,
  and completion-gate facts. The Trails `regrade` operator command now supports
  positional `<from> <to>` regrade runs and exposes the same capability through
  the curated MCP surface.
- ee9f3ae: Let Warden fix capabilities declare downstream scan targets and have Regrade
  honor those targets for Warden-backed term-rewrite classes.

  Dogfood the first safe facet-to-trailhead prose rewrite through project-local
  Warden rules and Regrade.

- 982a4d7: Add Regrade path-scope exclusion globs for vocabulary runs and expose them
  through the `trails regrade` CLI/MCP contract.
- 1540233: Add Regrade scan inventory summaries that group matched files by extension and
  top-level path, with occurrence counts for vocabulary regrade reports.
- de878bd: Let Trails project config provide default Regrade vocabulary scope settings,
  with explicit CLI or MCP plan inputs overriding those defaults.
- a0126d9: Add Warden `scope.exclude` globs through project config and the Trails CLI
  wrapper so governance runs can exclude local notes, scratch space, and generated
  state without dropping durable skills or plugin assets from scope.
- a079073: Rename Regrade path-scope scan controls from `ignore` to `exclude` across CLI, MCP, and project config.
- 6a26a08: Rename Warden governance scope controls from jurisdiction ignore settings to `scope.exclude` across config, CLI, and Trails surfaces.
- Updated dependencies [e2f3d23]
- Updated dependencies [9be2b7e]
- Updated dependencies [47f782c]
- Updated dependencies [ee9f3ae]
- Updated dependencies [982a4d7]
- Updated dependencies [1540233]
- Updated dependencies [a0126d9]
- Updated dependencies [4cd5d4e]
- Updated dependencies [a079073]
- Updated dependencies [6a26a08]
- Updated dependencies [38907cc]
  - @ontrails/regrade@1.0.0-beta.31
  - @ontrails/warden@1.0.0-beta.31
  - @ontrails/mcp@1.0.0-beta.31
  - @ontrails/wayfinder@1.0.0-beta.31
  - @ontrails/core@1.0.0-beta.31
  - @ontrails/commander@1.0.0-beta.31
  - @ontrails/adapter-kit@1.0.0-beta.31
  - @ontrails/cli@1.0.0-beta.31
  - @ontrails/config@1.0.0-beta.31
  - @ontrails/http@1.0.0-beta.31
  - @ontrails/observe@1.0.0-beta.31
  - @ontrails/permits@1.0.0-beta.31
  - @ontrails/topographer@1.0.0-beta.31
  - @ontrails/tracing@1.0.0-beta.31

## 1.0.0-beta.30

### Patch Changes

- 5510807: Treat npm `ETARGET` exact-version probes as unpublished target versions during registry readiness checks.
- b0ff8b9: Teach the registry preflight to verify first-time package publishes when npm's package summary lags behind dist-tags and tarball availability.
  - @ontrails/commander@1.0.0-beta.30
  - @ontrails/adapter-kit@1.0.0-beta.30
  - @ontrails/cli@1.0.0-beta.30
  - @ontrails/config@1.0.0-beta.30
  - @ontrails/core@1.0.0-beta.30
  - @ontrails/http@1.0.0-beta.30
  - @ontrails/mcp@1.0.0-beta.30
  - @ontrails/observe@1.0.0-beta.30
  - @ontrails/permits@1.0.0-beta.30
  - @ontrails/regrade@1.0.0-beta.30
  - @ontrails/topographer@1.0.0-beta.30
  - @ontrails/tracing@1.0.0-beta.30
  - @ontrails/warden@1.0.0-beta.30
  - @ontrails/wayfinder@1.0.0-beta.30

## 1.0.0-beta.29

### Patch Changes

- 52425c5: Consolidate registry verdicts behind one shared `packageRegistry` classifier.

  `apps/trails/src/release` now derives every package's registry state — `complete`, `needs-publish`, `first-time-package`, `needs-tag-repair`, `tag-points-ahead`, `registry-inaccessible` — from a single `classifyPackageRegistryState` function, fed by an exact-version probe (`npm view <name>@<version>`). The release policy engine and the registry preflight both consume it, so their verdicts can no longer drift, and the missing "is the target version actually published" fact is now first-class.

  The preflight check is phase-aware: `publish:registry-check` (ready) treats an unpublished target or a behind dist-tag as expected pre-publish work rather than a failure, while `publish:registry-check:published` still requires every package to be fully published and tagged. This fixes the confusing failure seen when the repo is several releases ahead of the published `beta` tag. Exact-version probes run with bounded concurrency so release checks stay responsive. No publish or dist-tag mutation is performed.

  - @ontrails/commander@1.0.0-beta.29
  - @ontrails/adapter-kit@1.0.0-beta.29
  - @ontrails/cli@1.0.0-beta.29
  - @ontrails/config@1.0.0-beta.29
  - @ontrails/core@1.0.0-beta.29
  - @ontrails/http@1.0.0-beta.29
  - @ontrails/mcp@1.0.0-beta.29
  - @ontrails/observe@1.0.0-beta.29
  - @ontrails/permits@1.0.0-beta.29
  - @ontrails/regrade@1.0.0-beta.29
  - @ontrails/topographer@1.0.0-beta.29
  - @ontrails/tracing@1.0.0-beta.29
  - @ontrails/warden@1.0.0-beta.29
  - @ontrails/wayfinder@1.0.0-beta.29

## 1.0.0-beta.28

### Patch Changes

- 9d679cf: Make generated release publish policy gather CI proof only for `publish:auto`, reuse generated release PR head proof when it matches the released tree, tolerate duplicate pending checks after a required check has passed, and log registry readiness separately from publish authorization.
- 32dc2f3: Let generated release PR labeling treat trusted Graphite merge-queue proof with green required CI as source stack evidence for `publish:auto`, alongside explicit `stack:boundary` labels.
  - @ontrails/commander@1.0.0-beta.28
  - @ontrails/adapter-kit@1.0.0-beta.28
  - @ontrails/cli@1.0.0-beta.28
  - @ontrails/config@1.0.0-beta.28
  - @ontrails/core@1.0.0-beta.28
  - @ontrails/http@1.0.0-beta.28
  - @ontrails/mcp@1.0.0-beta.28
  - @ontrails/observe@1.0.0-beta.28
  - @ontrails/permits@1.0.0-beta.28
  - @ontrails/regrade@1.0.0-beta.28
  - @ontrails/topographer@1.0.0-beta.28
  - @ontrails/tracing@1.0.0-beta.28
  - @ontrails/warden@1.0.0-beta.28
  - @ontrails/wayfinder@1.0.0-beta.28

## 1.0.0-beta.27

### Patch Changes

- a4727ec: Sync Bun lockfile workspace metadata during package versioning so generated release PRs cannot carry stale first-party package versions.
  - @ontrails/commander@1.0.0-beta.27
  - @ontrails/adapter-kit@1.0.0-beta.27
  - @ontrails/cli@1.0.0-beta.27
  - @ontrails/config@1.0.0-beta.27
  - @ontrails/core@1.0.0-beta.27
  - @ontrails/http@1.0.0-beta.27
  - @ontrails/mcp@1.0.0-beta.27
  - @ontrails/observe@1.0.0-beta.27
  - @ontrails/permits@1.0.0-beta.27
  - @ontrails/regrade@1.0.0-beta.27
  - @ontrails/topographer@1.0.0-beta.27
  - @ontrails/tracing@1.0.0-beta.27
  - @ontrails/warden@1.0.0-beta.27
  - @ontrails/wayfinder@1.0.0-beta.27

## 1.0.0-beta.26

### Patch Changes

- 40cd7b4: Add a release-pack coherence guard that runs packed package validation for generated release branches and package release metadata changes.
- 1307568: Centralize Trails config module path conventions, move local config overrides to root `trails.config.local.*`, scaffold the matching gitignore entries, and load project-local Warden rules from `.trails/rules.ts` or `.trails/rules/`.
- 0fe873a: Normalize generated project guidance and scaffold ignores around the root `trails.lock` and committed `.trails/` control model.
- 38cd9d6: Add a shared Trails config file loader that treats `trails.config.ts` as the natural primary while supporting JSON, JSONC, YAML, and TOML peer formats. Release and Warden config loading now consume the same loader and local overrides can be authored as data files.
- f8403c4: Collapse normal topo compilation onto one root `trails.lock` envelope that embeds the TopoGraph, hash, and summary while keeping legacy `.trails/trails.lock` plus `.trails/topo.lock` readers for migration compatibility.
- 371d19e: Move the default `trails.db` location to the per-user Trails state store, expose deterministic state-store path helpers, stop scaffolding disposable `.trails/cache` and `.trails/state` directories, and update topo-store documentation for the global-state substrate.
- Updated dependencies [4e75b85]
- Updated dependencies [1307568]
- Updated dependencies [ef09e46]
- Updated dependencies [38cd9d6]
- Updated dependencies [f8403c4]
- Updated dependencies [371d19e]
- Updated dependencies [ff48e41]
  - @ontrails/regrade@1.0.0-beta.26
  - @ontrails/config@1.0.0-beta.26
  - @ontrails/core@1.0.0-beta.26
  - @ontrails/warden@1.0.0-beta.26
  - @ontrails/topographer@1.0.0-beta.26
  - @ontrails/wayfinder@1.0.0-beta.26
  - @ontrails/tracing@1.0.0-beta.26
  - @ontrails/commander@1.0.0-beta.26
  - @ontrails/adapter-kit@1.0.0-beta.26
  - @ontrails/cli@1.0.0-beta.26
  - @ontrails/http@1.0.0-beta.26
  - @ontrails/mcp@1.0.0-beta.26
  - @ontrails/observe@1.0.0-beta.26
  - @ontrails/permits@1.0.0-beta.26

## 1.0.0-beta.25

### Minor Changes

- b9a7d8a: Add generated release PR policy automation with managed publish/channel/release
  labels, stack-boundary source evidence, and inverse active-changeset release
  fact validation.

### Patch Changes

- 578731d: `trails doctor` now returns the underlying validation error when the app topo is invalid, instead of crashing with a redacted "Internal server error". The diagnostic command reports the diagnosis: validation failures surface with their category, message, and (with the commander detail rendering) the issue list.
- c5258ea: Fix the scaffolded AGENTS.md layer guidance to say "cross-cutting trail wrapping" — the cross→compose vocabulary cutover had renamed the standard English collocation, so every generated app shipped the nonsense phrase "compose-cutting".
- b991263: Retire the package-owned `regrade.downstream.report` trail wrapper so the Trails operator app owns the public Regrade surface while `@ontrails/regrade` exposes the reusable engine APIs and report schema.
- c75c6cc: Collapse the duplicate `diff` trail into the canonical `survey.diff` contract while keeping `trails diff` available as a CLI route alias.
- 7b7cd6a: Centralize the Trails operator root-directory and fresh-app lease preamble so topo-reading commands share the same load/release flow.
- c36aca9: Preserve existing Result error boundaries directly and widen Warden pass-through
  coaching beyond trail blazes.
- c1bc0d3: Add the `wayfind.outline` source-navigation trail and expose it through the Trails CLI and MCP surfaces.
- 0d213b1: Enrich compact `wayfind outline --review` text with existing trail intent, schema, and example-count facts when saved graph artifacts are available.
- dbf4ff4: Emit structured CLI error envelopes for JSON/JSONL command failures and map compile-time Trails DB lock contention to a retryable timeout instead of a generic internal error.
- 8e1c2ff: Wire adapter and error fact selection into the unified `trails wayfind` command.
- da39b89: Add the unified `trails wayfind` navigation command over targets, filters, and
  views, and remove the old `wayfind find` search alias during the v1 Wayfinder
  surface cutover.
- 2059666: Add relational `trails wayfind` flags for downstream, upstream, and nearby graph navigation.
- 2c08afe: Expose MCP trail graph fact resources and enable them for the Trails operator MCP surface.
- 4b538d1: Start the `trails wayfind --source live` cutover by routing live overview and ID lookup through the fresh app survey path.
- dd98701: Update CLI and agent guidance to teach the unified Wayfinder navigation surface and live-source bridge.
- f1e6efa: Expand the Wayfinder dogfood smoke to exercise the unified navigation command shape.
- 60fa8f5: Expose the saved graph diff as a distinct `wayfind diff` CLI command and MCP tool.
- a8e4dc3: Clean up the Wayfinder navigation grammar before RC, including explicit pattern/query/file selectors, target-bound dependency and impact flags, drift-first provenance fields, stricter fires declaration diagnostics, and updated operator dogfood coverage.
- a528239: Keep Wayfinder artifact drift aligned with rejected and force-annotated topo compiles.
- de79459: Expand Wayfinder dogfood smoke coverage across demo graph facts, relation views, and artifact provenance failures.
- f757cd7: Publish Regrade's downstream report and AST rewrite APIs, and expose a dry-run
  by default `trails regrade` operator command with explicit apply mode.
- 9bcf34e: Add trail-owned CLI command projection metadata and serialize resolved command
  route facts for downstream tools.
- f7d97fc: Expose resolved CLI command routes through schema helpers, the Trails operator
  schema command, and Wayfinder trail contract output.
- 59d10da: Dogfood CLI command route aliases through the Trails operator, saved Topographer artifacts, and Wayfinder contract inspection.
- df13faf: Tighten Wayfinder navigation review findings: carry adapter filters into included adapter facts, keep live-source outline off the operator MCP surface until host-root binding exists, make unknown MCP resources protocol errors, route secondary Wayfinder graph populations through unified flags, and keep undeclared string `ctx.compose()` calls as Warden errors.
- Updated dependencies [60caabf]
- Updated dependencies [a9fdbc7]
- Updated dependencies [f8fd6ca]
- Updated dependencies [b991263]
- Updated dependencies [0fcc42b]
- Updated dependencies [c36aca9]
- Updated dependencies [c1bc0d3]
- Updated dependencies [f556559]
- Updated dependencies [75417bb]
- Updated dependencies [6250729]
- Updated dependencies [d73c38e]
- Updated dependencies [3befcf1]
- Updated dependencies [dbf4ff4]
- Updated dependencies [14dc577]
- Updated dependencies [4f48166]
- Updated dependencies [2d9e73a]
- Updated dependencies [da39b89]
- Updated dependencies [2c08afe]
- Updated dependencies [f1e6efa]
- Updated dependencies [f1e6efa]
- Updated dependencies [f1e6efa]
- Updated dependencies [a8e4dc3]
- Updated dependencies [a528239]
- Updated dependencies [f757cd7]
- Updated dependencies [a4f9cf6]
- Updated dependencies [9bcf34e]
- Updated dependencies [1d3ae74]
- Updated dependencies [f7d97fc]
- Updated dependencies [00c0cf8]
- Updated dependencies [59d10da]
- Updated dependencies [b313c58]
- Updated dependencies [f245fa0]
- Updated dependencies [d9c6e50]
- Updated dependencies [f1e6efa]
- Updated dependencies [caff950]
- Updated dependencies [df13faf]
  - @ontrails/commander@1.0.0-beta.25
  - @ontrails/mcp@1.0.0-beta.25
  - @ontrails/warden@1.0.0-beta.25
  - @ontrails/regrade@1.0.0-beta.25
  - @ontrails/core@1.0.0-beta.25
  - @ontrails/http@1.0.0-beta.25
  - @ontrails/topographer@1.0.0-beta.25
  - @ontrails/wayfinder@1.0.0-beta.25
  - @ontrails/cli@1.0.0-beta.25
  - @ontrails/adapter-kit@1.0.0-beta.25
  - @ontrails/observe@1.0.0-beta.25
  - @ontrails/permits@1.0.0-beta.25
  - @ontrails/tracing@1.0.0-beta.25

## 1.0.0-beta.24

### Patch Changes

- dac49c2: Restore caller-facing direct input for `trails run` so positional JSON,
  `--input-json`, and `--input` payloads map to the target trail input unless
  callers explicitly use the `input` wrapper for control-field collisions.
  - @ontrails/commander@1.0.0-beta.24
  - @ontrails/adapter-kit@1.0.0-beta.24
  - @ontrails/cli@1.0.0-beta.24
  - @ontrails/core@1.0.0-beta.24
  - @ontrails/http@1.0.0-beta.24
  - @ontrails/mcp@1.0.0-beta.24
  - @ontrails/observe@1.0.0-beta.24
  - @ontrails/permits@1.0.0-beta.24
  - @ontrails/topographer@1.0.0-beta.24
  - @ontrails/tracing@1.0.0-beta.24
  - @ontrails/warden@1.0.0-beta.24
  - @ontrails/wayfinder@1.0.0-beta.24

## 1.0.0-beta.23

### Patch Changes

- 7c037a0: Allow `trails release check` to pass as a no-op in generated single-package apps
  that do not declare package workspaces.
- Updated dependencies [9c5ecdc]
  - @ontrails/http@1.0.0-beta.23
  - @ontrails/commander@1.0.0-beta.23
  - @ontrails/adapter-kit@1.0.0-beta.23
  - @ontrails/cli@1.0.0-beta.23
  - @ontrails/core@1.0.0-beta.23
  - @ontrails/mcp@1.0.0-beta.23
  - @ontrails/observe@1.0.0-beta.23
  - @ontrails/permits@1.0.0-beta.23
  - @ontrails/topographer@1.0.0-beta.23
  - @ontrails/tracing@1.0.0-beta.23
  - @ontrails/warden@1.0.0-beta.23
  - @ontrails/wayfinder@1.0.0-beta.23

## 1.0.0-beta.22

### Patch Changes

- cdee4d0: Emit formatter-clean fresh scaffold files so generated apps pass their own
  `format:check` script before any manual cleanup.
  - @ontrails/commander@1.0.0-beta.22
  - @ontrails/adapter-kit@1.0.0-beta.22
  - @ontrails/cli@1.0.0-beta.22
  - @ontrails/core@1.0.0-beta.22
  - @ontrails/http@1.0.0-beta.22
  - @ontrails/mcp@1.0.0-beta.22
  - @ontrails/observe@1.0.0-beta.22
  - @ontrails/permits@1.0.0-beta.22
  - @ontrails/topographer@1.0.0-beta.22
  - @ontrails/tracing@1.0.0-beta.22
  - @ontrails/warden@1.0.0-beta.22
  - @ontrails/wayfinder@1.0.0-beta.22

## 1.0.0-beta.21

### Minor Changes

- bb5a219: Add the public `create.versions` trail (`trails create versions`). Scaffold dependency version derivation graduates from `scripts/sync-scaffold-versions.ts` into the `create` surface: check mode verifies `apps/trails/src/scaffold-versions.generated.ts` is current, write mode regenerates it, and the root script remains as a thin compatibility wrapper.

### Patch Changes

- 4c0041c: Expose `wayfind.errors` and `wayfind.adapters` as read-only direct tools on the Trails operator MCP surface.
- 4cca012: Add the `wayfind.errors` graph-read trail and expose it through the Trails CLI for local error-fact inspection.
- 708b861: Expose `wayfind.adapters` over adapter-kit fact reports and add it to the Trails operator CLI Wayfinder surface.
- b6579b8: Expose selected Wayfinder graph-read queries through the local `trails wayfind` CLI command group for dogfooding saved topo artifacts.
- 52e15bc: Repair fresh app loading so mirrored workspace modules can resolve first-party workspace packages and their installed package dependencies from the mirror.
- d4ec336: Add a repo-level Wayfinder dogfood smoke command that exercises the local
  Trails CLI against exported operator topo artifacts.
- 0d1472a: Expose release rules config helpers from `@ontrails/trails/release` so
  projects can compose release policy into `trails.config.ts`.
- 8f681ae: Move release rule evaluation into the Trails app package and export the
  release check and public trail contract fact helpers from
  `@ontrails/trails/release`.
- 9e77ae1: Expose release rule evaluation through the `trails release check` command and
  the Trails MCP operator surface, with JSON output available through the shared
  CLI output mode.
- fd676c4: Expose the native Bun release binding from `@ontrails/trails/release` and keep publish and registry scripts as compatibility wrappers.
- 0ccb3e5: Add `release.smoke` as the public Trails release confidence surface for packed artifact and Wayfinder dogfood checks.
- Updated dependencies [99523f2]
- Updated dependencies [5e301d2]
- Updated dependencies [4cca012]
- Updated dependencies [3caa263]
- Updated dependencies [708b861]
- Updated dependencies [5be032c]
  - @ontrails/core@1.0.0-beta.21
  - @ontrails/permits@1.0.0-beta.21
  - @ontrails/topographer@1.0.0-beta.21
  - @ontrails/wayfinder@1.0.0-beta.21
  - @ontrails/adapter-kit@1.0.0-beta.21
  - @ontrails/warden@1.0.0-beta.21
  - @ontrails/commander@1.0.0-beta.21
  - @ontrails/cli@1.0.0-beta.21
  - @ontrails/http@1.0.0-beta.21
  - @ontrails/mcp@1.0.0-beta.21
  - @ontrails/observe@1.0.0-beta.21
  - @ontrails/tracing@1.0.0-beta.21

## 1.0.0-beta.20

### Minor Changes

- 396136a: Add the Trails operator MCP entrypoint with deferred surface facets and cold-context resources.

### Patch Changes

- 851a2a3: Derive trail caller and blaze input types from the authored input schema while keeping one public input contract.
- d89a889: Project selected Wayfinder graph-read trails into the Trails operator MCP surface alongside clearer first-class operator tools.
- f67cd2a: Document Wayfinder as a real graph-read query catalog instead of a shell-only
  package, including MCP exposure guidance, agent skill guidance, and release
  notes for the v0 catalog and its deferred non-goals.
- Updated dependencies [851a2a3]
- Updated dependencies [eee1307]
- Updated dependencies [9bec01c]
- Updated dependencies [accb9ec]
- Updated dependencies [8bc0708]
- Updated dependencies [6901776]
- Updated dependencies [f67cd2a]
- Updated dependencies [c65c465]
- Updated dependencies [38f62f8]
- Updated dependencies [b248d4a]
- Updated dependencies [5364df1]
- Updated dependencies [2067441]
- Updated dependencies [6c3296c]
  - @ontrails/core@1.0.0-beta.20
  - @ontrails/warden@1.0.0-beta.20
  - @ontrails/topographer@1.0.0-beta.20
  - @ontrails/adapter-kit@1.0.0-beta.20
  - @ontrails/mcp@1.0.0-beta.20
  - @ontrails/wayfinder@1.0.0-beta.20
  - @ontrails/commander@1.0.0-beta.20
  - @ontrails/cli@1.0.0-beta.20
  - @ontrails/http@1.0.0-beta.20
  - @ontrails/observe@1.0.0-beta.20
  - @ontrails/permits@1.0.0-beta.20
  - @ontrails/tracing@1.0.0-beta.20

## 1.0.0-beta.19

### Major Changes

- 1eb5bdc: Rename first-class trail composition from the `cross` API family to the `compose` family across core contracts, testing helpers, topo projections, Warden rules, CLI scaffolds, and docs. `composes`, `ctx.compose`, `composeInput`, and `Compose*` type names are now the public authoring vocabulary; topo persistence migrates legacy composition rows and graph keys forward.
- 120caf5: Promote topo artifact commands to `trails compile` and `trails validate`.

### Patch Changes

- e41c382: Document beta-channel install guidance in package and adapter README install snippets so consumers use explicit `@beta` (or pinned `1.0.0-beta.N`) tags instead of accidental `latest` resolution during the prerelease line. Adds the policy doc at `docs/releases/beta-channel-policy.md`, prints both `latest` and `beta` dist-tags in `bun run publish:registry-check`, and aligns plugin/skill install snippets.
- 14714b8: Add a beta.15 to beta.19 downstream migration guide (`docs/releases/beta15-to-beta19.md`) that ties together package install, CLI/MCP/HTTP surface decisions, public output schemas, contract testing, resource mocks / `unmockable`, error taxonomy, observability, Topographer artifact workflow, layer evolution, the `cross`→`compose` composition rename, trail-versioning runtime adoption, and adapter authoring. Linked from `docs/index.md` Release Notes and cross-references the focused migration guides under `docs/migration/`.
- 91328d3: Make `trails create` reruns reconcile existing scaffold files instead of overwriting present files and then failing on existing surfaces.
- 6471b73: Preserve the original `create.scaffold` Result boundary when `trails create` cannot scaffold a project.
- 51aac45: Add `entity.list` and `entity.delete` trails to the generated entity starter so fresh scaffolds model complete CRUD coverage.
- 5efa32c: Generate project-level `AGENTS.md` and `CLAUDE.md` guidance so new Trails apps
  start with canonical agent instructions.
- 88c0316: Generate a contextual `README.md` for new Trails projects with first-run
  commands, selected surfaces, starter notes, and agent guidance pointers.
- 99154d4: Generate `tsconfig.tests.json` in new Trails projects so root test files are
  covered by editor TypeScript tooling without changing build output.
- 492f71c: Move CLI, MCP, HTTP, established-surface, and surface-parity helpers behind explicit subpaths so root contract testing imports no longer require optional surface peers. The Trails CLI scaffolder now emits `import { testAllEstablished } from '@ontrails/testing/established'` for generated verification.
- 4bc8a99: Clarify the Topographer artifact workflow around top-level `trails compile`, `trails validate`, and `trails diff` commands, including explicit diagnostics for retired `trails topo compile`, `trails topo verify`, and `trails topo check` attempts.
- 16cb740: Run examples and contract checks across live trail version entries, and project version-entry example coverage into topo and survey reports.
- 92e709b: Declare explicit permit scopes on mutating built-in CLI trails and scaffolded entity starter trails.

  Preserve the resolved CLI permit on result callbacks so run-collision recovery can re-execute protected trails without losing authorization context.

- 1f48342: Preserve original Result error boundaries in CLI trails by returning existing Result failures directly instead of re-wrapping their errors.
- c14aa3a: Report structured entry and graph force audit details from `trails doctor`.
- 2df73cc: Configure scaffolded Trails projects to allow `TODO :::` fieldwork markers while keeping standard `TODO:` warning comments blocked.
- 7f50fe2: Add version lifecycle CLI trails for revising, deprecating, archiving, and diagnosing trail version entries.
- 653d1fc: Add a top-level `trails diff` command and extend TopoGraph diffs with version, marker, lifecycle status, support set, and force-event audit details.
- 2e76288: Add graph-only force event projection for forced compile break acceptance and block unforced breaking topo changes.
- 52e4e8f: Add the `@ontrails/trails` CLI package and core framework command scripts to newly scaffolded projects.
- 58be821: Generated projects now pin `@ontrails/*` packages to the exact scaffolded
  package version instead of emitting caret prerelease ranges.
- da7cbcb: Generated projects now include a minimal `.trails/scaffold.json` provenance
  breadcrumb recording the scaffold schema version, package version, starter
  template, and generation timestamp.
- fc00aeb: Add adapter target conformance metadata and scaffold extracted HTTP adapters through `trails create adapter`.
- 1c975c3: Define the Warden fix-metadata contract (`WardenFix`, `WardenFixCapability`, `WardenFixClass`, `WardenFixSafety`, `WardenFixEdit`) with optional `fix` metadata on diagnostics and rule metadata, projected through the guide, manifest, markdown, and agent guidance. Export `wardenFixClasses`/`wardenFixSafeties` value arrays and surface the rule `fix` capability in the `warden.guide` trail output schema. Dormant until a rule declares it.
- d5d518e: Add `warden --fix` to apply safe source fixes. The executor applies only `safety: 'safe'` edits last-to-first, re-reading and rewriting affected files, while review-required, edit-less, and topo diagnostics stay reported but unapplied. The report surfaces applied, changed-file, and skipped counts.

  Expose `fix` through the Trails app wrapper and mark the `warden` trail as write intent with explicit public access because `fix: true` mutates source files while the local governance command remains directly runnable.

- 678cb1c: Expose the shared adapter readiness engine through Warden's opt-in
  `--adapter-check` diagnostics and the local `trails adapter check` authoring
  workflow.
- 619cb15: Add a Warden rule (`no-destructured-compose`) that coaches trail blazes to call `ctx.compose(...)` directly instead of destructuring `compose` from the context.

  Keep the generated `create` trail on the direct `ctx.compose(...)` shape so framework-authored trails follow the same composition guidance.

- Updated dependencies [bb81ffe]
- Updated dependencies [e41c382]
- Updated dependencies [ed5926b]
- Updated dependencies [a2f1825]
- Updated dependencies [a2f1825]
- Updated dependencies [1eb5bdc]
- Updated dependencies [f8d80b9]
- Updated dependencies [94a8380]
- Updated dependencies [94a8380]
- Updated dependencies [846a597]
- Updated dependencies [8638dae]
- Updated dependencies [8638dae]
- Updated dependencies [8638dae]
- Updated dependencies [f0f7e2f]
- Updated dependencies [223aaad]
- Updated dependencies [3125f4d]
- Updated dependencies [2494dc6]
- Updated dependencies [4bc8a99]
- Updated dependencies [120caf5]
- Updated dependencies [2d53717]
- Updated dependencies [16cb740]
- Updated dependencies [8894ecb]
- Updated dependencies [fdf7ec9]
- Updated dependencies [92e709b]
- Updated dependencies [d76be13]
- Updated dependencies [84f56a5]
- Updated dependencies [64fb15a]
- Updated dependencies [653d1fc]
- Updated dependencies [431b04c]
- Updated dependencies [2e76288]
- Updated dependencies [5d88104]
- Updated dependencies [f04a9ef]
- Updated dependencies [fc00aeb]
- Updated dependencies [1c975c3]
- Updated dependencies [48d5ff4]
- Updated dependencies [d5d518e]
- Updated dependencies [216bf10]
- Updated dependencies [ab1c77c]
- Updated dependencies [8ca5b85]
- Updated dependencies [4f43874]
- Updated dependencies [678cb1c]
- Updated dependencies [5874fd6]
- Updated dependencies [619cb15]
- Updated dependencies [4642268]
- Updated dependencies [9bab0cf]
- Updated dependencies [3ceeba8]
- Updated dependencies [beafd03]
- Updated dependencies [7b173e0]
- Updated dependencies [6e50e7b]
- Updated dependencies [48edf8d]
- Updated dependencies [12ffa3b]
- Updated dependencies [2f262f7]
- Updated dependencies [58b01f2]
  - @ontrails/adapter-kit@1.0.0-beta.19
  - @ontrails/core@1.0.0-beta.19
  - @ontrails/cli@1.0.0-beta.19
  - @ontrails/commander@1.0.0-beta.19
  - @ontrails/http@1.0.0-beta.19
  - @ontrails/mcp@1.0.0-beta.19
  - @ontrails/topographer@1.0.0-beta.19
  - @ontrails/warden@1.0.0-beta.19
  - @ontrails/observe@1.0.0-beta.19
  - @ontrails/tracing@1.0.0-beta.19
  - @ontrails/permits@1.0.0-beta.19

## 1.0.0-beta.18

### Patch Changes

- Updated dependencies [c0b2948]
- Updated dependencies [fc3219c]
- Updated dependencies [bc2d327]
- Updated dependencies [bf44972]
- Updated dependencies [57c8672]
- Updated dependencies [510ea50]
- Updated dependencies [e0ae995]
  - @ontrails/http@1.0.0-beta.18
  - @ontrails/observe@1.0.0-beta.18
  - @ontrails/tracing@1.0.0-beta.18
  - @ontrails/commander@1.0.0-beta.18
  - @ontrails/cli@1.0.0-beta.18
  - @ontrails/core@1.0.0-beta.18
  - @ontrails/mcp@1.0.0-beta.18
  - @ontrails/permits@1.0.0-beta.18
  - @ontrails/topographer@1.0.0-beta.18
  - @ontrails/warden@1.0.0-beta.18

## 1.0.0-beta.17

### Patch Changes

- 41276d2: Expose a shipped surface projection inventory through survey output and trail detail reports.
- Updated dependencies [3dc8254]
- Updated dependencies [61497c5]
  - @ontrails/core@1.0.0-beta.17
  - @ontrails/cli@1.0.0-beta.17
  - @ontrails/commander@1.0.0-beta.17
  - @ontrails/http@1.0.0-beta.17
  - @ontrails/mcp@1.0.0-beta.17
  - @ontrails/observe@1.0.0-beta.17
  - @ontrails/permits@1.0.0-beta.17
  - @ontrails/topographer@1.0.0-beta.17
  - @ontrails/tracing@1.0.0-beta.17
  - @ontrails/warden@1.0.0-beta.17

## 1.0.0-beta.16

### Major Changes

- abc8c68: Move the brief capability report from the bare `survey` flag surface to the role-anchored `survey.brief` trail.
- 04e2a2e: Move saved contract diffing from the bare `survey` flag surface to the `survey.diff` trail, with optional `against` targets and `breakingOnly` filtering.
- ed171d5: Split `trails survey` detail inspection into role-anchored `survey.trail`, `survey.resource`, and `survey.signal` trails while keeping bare `survey <id>` as an all-kinds lookup. Remove the temporary `survey --openapi` and `topo.show` CLI shapes. CLI command projection now supports executable parent commands with positional arguments alongside child commands.
- de30d6c: Introduce `topo.compile` as the canonical trail for writing `.trails` lockfile
  and surface artifacts, remove the `survey --generate` mode, and update drift
  guidance to point at the compile command.
- 938f005: Cut CLI topo compile and survey diff surfaces over to the lock v3 artifact family. `topo.compile` now reports `topoPath` for `.trails/topo.lock`, survey diff accepts explicit `topo.lock` files and directories containing `topo.lock`, and new scaffolds no longer ignore committed root lock artifacts.
- 10eae9a: Migrate the Trails workspace to the documented `.trails/` layout: committed `.lock` files at the workspace root, ignored `cache/` for rebuildable derived data, ignored `state/` for mutable runtime state, and `.trails/config.local.{ts,js}` for local overrides. The default SQLite path is now `.trails/state/trails.db`. Workspace bootstrap creates only `cache/` and `state/` — the legacy `dev/` and `generated/` subdirectories are no longer created. Dev reset cleans both the new `.trails/state/` paths and legacy `.trails/trails.db*` and `.trails/dev/tracing.db*` paths for one cycle. Scaffold and workspace gitignores reflect the new layout.

  Workspace bootstrap is now owned by a single canonical source in `@ontrails/core`. The package exposes `ensureTrailsWorkspace()`, `WORKSPACE_GITIGNORE_CONTENT`, and `WORKSPACE_GITIGNORE_LINES`. `@ontrails/config` no longer exports its own `ensureWorkspace` (consumers should import from `@ontrails/core`). `trails create` now writes `.trails/.gitignore` during scaffolding so a fresh-scaffolded project's initial commit includes the workspace gitignore (resolves TRL-703).

### Minor Changes

- a18a25d: Update `trails warden` to use the shared `@ontrails/warden` command surface and final Sprint 1 flags.

  The integrated CLI now projects `--ci`, `--pre-push`, `--depth`, `--fail-on`, `--strict`, `--format`, `--lock`, `--drafts`, `--apps`, `--no-lock-mutation`, and the local Warden aliases into the same runner used by the package `warden` bin. The old `lintOnly`, `driftOnly`, and `tier` inputs are replaced by `--depth` and `--lock` semantics.

- 3b5697a: Add the `run` trail family to `apps/trails` for direct trail invocation by ID. `trails run <id> '<inline-json>'` resolves the trail in the current app's topo and executes it through the shared `run()` pipeline from `@ontrails/core`, returning a typed direct-invocation envelope. `run.examples` lists authored examples and `run.example` executes one named example with an actual-vs-expected comparison. Single-app resolution only on this branch; multi-app workspace resolution plus `--app` override land in TRL-406. Not-found maps to `Result.err(NotFoundError)` and CLI exit code 2 via the existing error taxonomy. Self-hosted: the trail family authors happy-path and not-found examples, exercised by `testExamples(app)`.
- fbd42fc: Unify structured CLI input around `--input <path|->` and `--input-json`.
  `--input` reads JSON from a file path or from stdin when the value is `-`;
  `--input-file`, `--stdin`, and the `structuredInputFieldByTrail` routing
  option are removed. Structured payloads now merge directly into each trail's
  typed input object, so `trails run` callers provide the inner trail payload
  under the run trail's `input` field.
- 63d1aef: Add `--quiet` / `-q` flag to strip the `inner-trail-result` envelope from `trails run` stdout. On success, stdout becomes the inner value JSON only (no `{ kind, trailId, value }` wrapper). Composes with `--json` / `--jsonl` (those control format; `--quiet` controls envelope vs unwrapped). Wired as a global CLI flag via `outputModePreset()` so all commands surface it; the run-trail-specific unwrap logic lives in `apps/trails/src/cli.ts` next to the existing collision-recovery wrapper.
- 5a3c245: Add `run.example` for named example execution. It loads a named example, executes the inner trail with the example's input, and compares actual vs expected per the example's contract (`expected` deep-equal, `expectedMatch` partial-match, or `error` class match). Returns a structured `RunExampleComparison` envelope with input/expected/actual/match/diff. The CLI surface helper prints an OK summary on match (exit 0), or a diff and `ValidationError` on mismatch (exit 1). Unknown example names produce `NotFoundError` (exit 2) with the available examples listed.
- 93e9d44: Add `run.examples` for listing a trail's examples without executing. The split run family gives examples listing its own typed input and structured `RunExamplesListing` output (`{ kind: 'examples-listing', trailId, examples }`) instead of adding an `--examples` mode flag to `run`. The CLI surface helper formats text-mode tables (name + truncated input + outcome) and unwraps to a JSON/JSONL array when `--json`/`--jsonl` is set. Trails with no examples emit `No examples defined` (text) or `[]` (JSON). Unknown trail IDs still surface `NotFoundError` (exit code 2).
- 8f5bda0: Wire workspace topo discovery into the `run` trail with collision UX. `run` accepts an optional `app?: string` input that auto-projects as `--app <name>` on the CLI. Resolution flow: `--app` provided → use it; else if the trail ID is unambiguous in the workspace index → use the single owning app; else if colliding → return `Result.err(AmbiguousError)` whose message names the candidates and suggests `--app`. The CLI surface adds a TTY-aware bridge (`tryRecoverFromRunCollision`) that prompts via clack when stdin is a TTY and the trail returned an `AmbiguousError`, then re-executes with the chosen app. Non-TTY contexts surface the error and exit with code 1. Trail logic stays surface-agnostic; TTY detection and prompts live in the CLI bridge.
- c8caa5e: Wire the `--trace` flag for the `trails run` family. Adds `tracePreset()` to `@ontrails/cli` (registered via the `presets` option) and threads `'trace'` through `META_FLAG_CANDIDATES` so the flag is treated as CLI metadata (never routed into trail input). On activation, `apps/trails/src/cli.ts` installs a per-invocation memory sink before `surface()` runs and finalizes it in a `finally` block: the post-execution tree (rendered via `renderTraceTree` from TRL-411) goes to stderr; the result still goes to stdout. With `--trace --json`, regular `trails run <id>` emits a single JSON envelope on stdout that includes `tracing: TraceRecord[]`; `trails run example <id> <exampleName>` keeps its comparison envelope, and `trails run examples <id>` remains a metadata read. `--quiet` keeps the tree on stderr and the unwrapped value on stdout, while `--jsonl` streams items as before. Sink registration is per-invocation so concurrent runs don't bleed records.
- f4b90c9: Add `--watch` for the `trails run` family. File-system events are cheap wake-ups; the rerun gate compares the resolved trail's surface-map entry hash so edits only rerun when the public contract for the watched trail changes. New `watchPreset()` exposes the boolean flag; `'watch'` is added to `META_FLAG_CANDIDATES` so the flag never routes into trail input. The watch loop in `apps/trails/src/run-watch.ts` runs once, then sets up a debounced (`100ms`) `node:fs.watch` filtered to `.ts`/`.tsx`/`.js`/`.mjs`/`.cjs` extensions in the trail's source directory. SIGINT closes the watcher cleanly. A short startup warmup window (`150ms`) suppresses the macOS FSEvents replay event that would otherwise produce a phantom rerun on first invocation.
- 2a2e072: Compose `--watch` with the split `run example` command and `--trace` cleanly. Moves the `--trace` session install/finalize bracket inside `runSurfaceOnce` so each watch rerun gets a fresh memory sink and stderr tree (previously the sink was process-scoped and accumulated records across reruns, suppressing the per-rerun tree until SIGINT). Adds integration tests covering the example-comparison rerun loop, trace-record freshness across reruns, and error recovery (a thrown rerun does not exit the watch loop). Documents the TDD-in-terminal workflow in the Direct Invocation ADR draft.
- 85c39c4: Add shell completion infrastructure and trail-ID completion. New `apps/trails/src/completions.ts` exposes `renderCompletionScript('bash' | 'zsh' | 'fish', binName)` and `renderTrailIdCompletions(workspaceRoot, prefix)` (reads the workspace topo via `buildWorkspaceTrailIndex`). Two new trails register on the topo: `completions` (returns the completion script for a chosen shell) and `completions.__complete` (the dynamic suggestion endpoint that the static script delegates to at tab-press time). Per-shell logic lives in a `Record<CompletionShell, ScriptRenderer>` lookup; the dynamic dispatch table is keyed by subcommand so TRL-416 (example-name completion) lands as a new entry.
- 6f5bf81: Add example-name completion to the dynamic suggestion endpoint. When the user tab-completes the example-name argument in `trails run example <trail-id> <prefix>`, the completion returns the named trail's `examples` array (filtered by prefix, sorted). New `renderTrailExampleCompletions(workspaceRoot, trailId, prefix)` helper resolves the trail's owning app via the workspace index, loads the topo with `tryLoadFreshAppLease`, and derives examples via `deriveStructuredTrailExamples`. Recoverable load/lookup failures return typed `RecoverableCompletionError` values from the helper and are suppressed to `[]` only at the internal `completions.__complete` shell boundary so tab completion stays quiet.
- 3d4e921: Add `trails completions install [--shell bash|zsh|fish]` for installing the completion script to the standard per-shell location. This is a CLI bridge command, not a topo trail: it uses `renderCompletionScript`, auto-detects `$SHELL` when `--shell` is omitted, creates parent directories as needed, and writes to:

  - bash → `~/.local/share/bash-completion/completions/trails`
  - zsh → `~/.local/share/zsh/site-functions/_trails` (user must add to `$fpath` if not already)
  - fish → `~/.config/fish/completions/trails.fish`

  Output reports `{ shell, path, created, message }`. Idempotent — second run reports `created: false` and overwrites with the freshest script. Detection failure (missing/unsupported `$SHELL`) returns `Result.err(ValidationError)` with a message naming the supported shells. Test seam allows injecting `homeDir` and `shellEnv` so the trail never mutates global state.

- 863d473: Add three attachment scopes for typed layers — trail, surface, topo — with composition order **topo → surface → trail → blaze**. `TrailSpec` and `Trail` gain `layers?: readonly Layer[]` (default `[]`). `topo()` accepts `{ layers: [...] }` as the third options argument; the topo carries those layers and they reach the executor via `ExecuteTrailOptions.topoLayers`. The CLI's `surface()`/`createProgram()`/`deriveCliCommands` already supports a `layers` option; that now flows through `runTrailOnce` as `surfaceLayers`. The executor builds the layer chain `[...topoLayers, ...surfaceLayers, ...trail.layers, ...options.layers]` so topo wraps surface wraps trail wraps blaze (verified by composition-order tests at every level). Survey's `TrailDetailReport` adds `composedLayers: { topo, surface, trail }` so agents can introspect the layer chain per trail. Backward-compatible: every new field is optional with a non-undefined default; existing call sites are unchanged.
- 802fdfc: Rename Warden guide manifest rule grouping from `category` to `concern` so the
  public JSON contract matches the source metadata field.
- f6fdc62: Add structured Warden remediation guidance to rule metadata, diagnostics, report output, and the `trails warden` result schema.
- a10ffa4: Add a Warden guide manifest projection and expose it through `trails warden guide` in markdown, agent-json, and manifest formats.

### Patch Changes

- 73622ae: Thread `ResourceSpec.config` through the built-in auth resource. Resource config schemas that accept `undefined` now receive their parsed default when config values are omitted, and `authResource` can materialize the no-op or JWT adapter from typed config while preserving existing mock and override paths.
- 25f3c5c: Add the dedicated `@ontrails/commander` adapter package and move the Commander runtime out of the `@ontrails/cli/commander` subpath. Extend the repo-local package-source guardrails to cover adapter package source as the Commander runtime moves under `adapters/`.
- f20cb51: Update generated CLI scaffolds and current-facing docs to use the dedicated `@ontrails/commander` adapter package.
- 20d7a5c: Enforce the shared safe error projection policy for public error bodies, diagnostics, serialized payloads, and CLI stderr.
- e898cc4: Add repo-level Knip dead-code detection and remove stale internal exports and unused package dependencies surfaced by the new check.
- 200bece: BREAKING: rename auth connector vocabulary to adapter.

  This stays on the current `1.0.0-beta` prerelease line: the package is part of
  the fixed `@ontrails/*` beta group, so beta-breaking API renames advance the
  next beta rather than opening a stable-major release line.

  - `AuthConnector` -> `AuthAdapter`
  - `authConnectorSchema` -> `authAdapterSchema`
  - `JwtConnectorOptions` -> `JwtAdapterOptions`
  - `createJwtConnector` -> `createJwtAdapter`
  - auth resource config discriminant `{ connector: 'jwt' | 'none' }` -> `{ adapter: 'jwt' | 'none' }`

  The `@ontrails/permits/jwt` subpath is unchanged. The internal `connectors/`
  source directory becomes `adapters/`. See
  `docs/migration/connector-to-adapter.md` for the full rename map.

  The Trails CLI package updates its generated auth-resource configuration to use
  the new `adapter` discriminant.

- 3395234: Move store adapter-binding helpers to `@ontrails/store/adapter-support` and topographer direct database/admin helpers to `@ontrails/topographer/backend-support`, keeping root exports focused on contract-level APIs.
- d40430d: Remove the retired `@ontrails/logging` workspace from the prerelease package set. Use `@ontrails/observe` for log and trace sink contracts and `@ontrails/logtape` for LogTape forwarding.
- 331e3a9: Relocate the topo-store public API from `@ontrails/core` to `@ontrails/topographer` per ADR-0042. Generic `trails-db` helpers (`openReadTrailsDb`, `openWriteTrailsDb`, `ensureSubsystemSchema`, `deriveTrailsDbPath`, `deriveTrailsDir`) stay in core because tracing and other subsystems share them.

  Breaking pre-1.0 beta change. Update consumer imports:

  ```diff
  - import { topoStore, createTopoStore, createMockTopoStore, createTopoSnapshot, listTopoSnapshots, pinTopoSnapshot, unpinTopoSnapshot, createStoredTopoSnapshot, getStoredTopoExport, countTopoSnapshots, countPinnedSnapshots, countPrunableSnapshots, pruneUnpinnedSnapshots } from '@ontrails/core';
  + import { topoStore, createTopoStore, createMockTopoStore, createTopoSnapshot, listTopoSnapshots, pinTopoSnapshot, unpinTopoSnapshot } from '@ontrails/topographer';
  + import { createStoredTopoSnapshot, getStoredTopoExport, countTopoSnapshots, countPinnedSnapshots, countPrunableSnapshots, pruneUnpinnedSnapshots } from '@ontrails/topographer/backend-support';
  ```

  The same root move applies to types `ReadOnlyTopoStore`, `MockTopoStoreSeed`, `TopoSnapshot`, `TopoStoreRef`, `TopoStoreExportRecord`, `TopoStoreResourceRecord`, `TopoStoreTrailRecord`, `TopoStoreTrailDetailRecord`, `CreateTopoSnapshotInput`, and `ListTopoSnapshotsOptions`. The direct DB helper type `StoredTopoExport` moves to `@ontrails/topographer/backend-support`.

  Core newly exports `activationSourceKey`, `projectActivationSourceDeclaration`, `activationSourceDeclarationSignature`, and the `ActivationSourceProjection` type — these were already used internally and are now part of the public surface so `@ontrails/topographer` (the only consumer that needs them) can import them through normal package channels.

- 4399fdb: Renamed `@ontrails/schema` to `@ontrails/topographer`. Mechanical rename only — no API changes. Update import sites from `@ontrails/schema` to `@ontrails/topographer`. See ADR-0042 for the durable graph substrate doctrine.
- dbd17db: Remove the unused legacy `@ontrails/logging` dependency from the Trails CLI app package.
- 2dd9cda: Promote ADR-0043 (Layer Evolution) from draft to accepted, amend it on 2026-05-04 to remove the briefly proposed `Middleware` split, and publish the Layer Evolution Migration Guide at `docs/migration/layer-evolution.md`.

  Documentation-only change capturing the post-implementation state of the layer-evolution work shipped across TRL-471 through TRL-476: typed `Layer` primitive with optional `input` schema, three attachment scopes (trail, surface, topo), CLI/MCP/HTTP surface projection of layer inputs, removal of `authLayer`, `autoIterateLayer`, and `dateShortcutsLayer`, and warden coaching via `no-legacy-layer-imports` (error). The migration guide is the durable countermeasure to the vocabulary churn flagged in ADR-0043's tradeoffs.

- ed7f6f6: Expand topo-store and survey trail detail records with resolved TopoGraph contract facts for blind-agent review.
- fb10112: Polish Warden guidance projection by preserving labels in plain-text doc links
  and reusing the shared diagnostic schema from the Trails CLI wrapper.
- 7a1d4a9: Rename the public resolved graph API from `SurfaceMap` to `TopoGraph`, including
  the derive, hash, diff, and current graph artifact I/O helpers.
- 84f595a: Add lock v3 manifest and `topo.lock` I/O. `trails.lock` now reads as a compact v3 manifest that points at the serialized TopoGraph artifact, and legacy v2/hash-only lock inputs fail with a regenerate instruction.
- d2cb9ba: Rename topo-store export artifacts from surface-era names to TopoGraph names. The `topo_exports` table now stores `topo_graph`, `topo_graph_hash`, and `lock_manifest`, and backend-support export records expose `topoGraphJson`, `topoGraphHash`, and `lockManifestJson`.
- 8ddf5ff: Extend `runWarden` into the shared Warden orchestration entrypoint with effective config resolution, depth/fail thresholds, rule facets, and multi-topo report metadata.

  Adapt the built-in `trails warden` wrapper to consume the readonly Warden report diagnostics contract without weakening its output schema.

- Updated dependencies [73622ae]
- Updated dependencies [e991a5b]
- Updated dependencies [25f3c5c]
- Updated dependencies [6300f70]
- Updated dependencies [d172013]
- Updated dependencies [c3fc5c3]
- Updated dependencies [20d7a5c]
- Updated dependencies [be5fb46]
- Updated dependencies [199304e]
- Updated dependencies [e898cc4]
- Updated dependencies [a8997ed]
- Updated dependencies [fe03945]
- Updated dependencies [2bf239e]
- Updated dependencies [200bece]
- Updated dependencies [e4beec9]
- Updated dependencies [3395234]
- Updated dependencies [d40430d]
- Updated dependencies [bcdc484]
- Updated dependencies [3f678d4]
- Updated dependencies [ed171d5]
- Updated dependencies [49c2e7d]
- Updated dependencies [de30d6c]
- Updated dependencies [331e3a9]
- Updated dependencies [c40865a]
- Updated dependencies [4399fdb]
- Updated dependencies [578e674]
- Updated dependencies [4b8d13b]
- Updated dependencies [4b8d13b]
- Updated dependencies [4b8d13b]
- Updated dependencies [4b8d13b]
- Updated dependencies [fbd42fc]
- Updated dependencies [63d1aef]
- Updated dependencies [6be2e95]
- Updated dependencies [819de09]
- Updated dependencies [be08686]
- Updated dependencies [112b9f2]
- Updated dependencies [893025e]
- Updated dependencies [ed888e2]
- Updated dependencies [2e05e27]
- Updated dependencies [9cdb0f2]
- Updated dependencies [c8caa5e]
- Updated dependencies [f4b90c9]
- Updated dependencies [eec5e9d]
- Updated dependencies [4e75129]
- Updated dependencies [47505fe]
- Updated dependencies [ebd4434]
- Updated dependencies [863d473]
- Updated dependencies [344f2f7]
- Updated dependencies [26f9ffd]
- Updated dependencies [66056ac]
- Updated dependencies [ad553a6]
- Updated dependencies [2dd9cda]
- Updated dependencies [b12e19b]
- Updated dependencies [ed7f6f6]
- Updated dependencies [fb10112]
- Updated dependencies [802fdfc]
- Updated dependencies [0bad534]
- Updated dependencies [bfabe09]
- Updated dependencies [7a1d4a9]
- Updated dependencies [84f595a]
- Updated dependencies [d2cb9ba]
- Updated dependencies [2cc05da]
- Updated dependencies [10eae9a]
- Updated dependencies [bbb1ea4]
- Updated dependencies [22c6c06]
- Updated dependencies [767eb41]
- Updated dependencies [82019a7]
- Updated dependencies [f6fdc62]
- Updated dependencies [a10ffa4]
- Updated dependencies [df9a7d0]
- Updated dependencies [7085f01]
- Updated dependencies [30a2c7e]
- Updated dependencies [81bffec]
- Updated dependencies [8ddf5ff]
- Updated dependencies [f5b6112]
- Updated dependencies [d675a53]
  - @ontrails/core@1.0.0-beta.16
  - @ontrails/cli@1.0.0-beta.16
  - @ontrails/permits@1.0.0-beta.16
  - @ontrails/commander@1.0.0-beta.16
  - @ontrails/warden@1.0.0-beta.16
  - @ontrails/observe@1.0.0-beta.16
  - @ontrails/tracing@1.0.0-beta.16
  - @ontrails/topographer@1.0.0-beta.16

## 1.0.0-beta.15

### Patch Changes

- 2003fa5: Prepare the Trails CLI for beta.15 release publishing: derive the CLI version from package metadata, scaffold publishable package ranges, add HTTP surface generation, include the scaffold toolchain dependencies, and avoid generating unsupported Warden flags.
- Updated dependencies [4ad6b25]
  - @ontrails/core@1.0.0-beta.15
  - @ontrails/cli@1.0.0-beta.15
  - @ontrails/tracing@1.0.0-beta.15
  - @ontrails/warden@1.0.0-beta.15
  - @ontrails/observe@1.0.0-beta.15
  - @ontrails/topographer@1.0.0-beta.15

## 1.0.0-beta.14

### Minor Changes

- 69057e9: Add hierarchical CLI command trees and structured input, enforce established-only topo exports across trailheads, move developer topo and tracker state onto shared `trails.db` with pins and maintenance flows, and ship schema-derived stores through `@ontrails/store` and its Drizzle runtime.

### Patch Changes

- Updated dependencies [69057e9]
  - @ontrails/cli@1.0.0-beta.14
  - @ontrails/core@1.0.0-beta.14
  - @ontrails/logging@1.0.0-beta.14
  - @ontrails/schema@1.0.0-beta.14
  - @ontrails/tracker@1.0.0-beta.14
  - @ontrails/warden@1.0.0-beta.14

## 1.0.0-beta.13

### Patch Changes

- Updated dependencies [6944147]
- Updated dependencies
  - @ontrails/core@1.0.0-beta.13
  - @ontrails/cli@1.0.0-beta.13
  - @ontrails/schema@1.0.0-beta.13
  - @ontrails/warden@1.0.0-beta.13
  - @ontrails/logging@1.0.0-beta.13

## 1.0.0-beta.12

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.12
  - @ontrails/cli@1.0.0-beta.12
  - @ontrails/logging@1.0.0-beta.12
  - @ontrails/schema@1.0.0-beta.12
  - @ontrails/warden@1.0.0-beta.12

## 1.0.0-beta.11

### Patch Changes

- Add services as a first-class primitive.

  Services make infrastructure dependencies declarative, injectable, and governable. Define a service with `provision()`, declare it on a trail with `provisions: [db]`, and access it with `db.from(ctx)` or `ctx.provision()`.

  **Core:** `provision()` factory, `ServiceSpec<T>`, `ServiceContext`, singleton resolution in `executeTrail`, in-flight creation dedup, `isService` guard, `findDuplicateServiceId`, topo service discovery and validation, `services` field on trail specs.

  **Testing:** Auto-resolution of `mock` factories in `testAll`, `testExamples`, `testContracts`, and `testCrosses`. Explicit `services` overrides with correct precedence (`explicit > ctx.extensions > auto-mock`). Service mock propagation through crossing graphs.

  **Warden:** `service-declarations` rule validates `db.from(ctx)` and `ctx.provision()` usage matches declared `provisions: [...]`. `service-exists` rule validates declared service IDs resolve in project context. Scope-aware AST walking skips nested function boundaries.

  **Trailheads:** Service overrides thread through `run` and `trailhead` on CLI, MCP, and HTTP.

  **Introspection:** Survey and trailhead map outputs include service graph. Topo exposes `.services`, `.getService()`, `.hasService()`, `.listServices()`, `.serviceIds()`, `.serviceCount`.

  **Docs:** ADR-009 accepted. Unified services guide, updated vocabulary, getting-started, architecture, and package READMEs.

- Updated dependencies
  - @ontrails/core@1.0.0-beta.11
  - @ontrails/warden@1.0.0-beta.11
  - @ontrails/cli@1.0.0-beta.11
  - @ontrails/schema@1.0.0-beta.11
  - @ontrails/logging@1.0.0-beta.11

## 1.0.0-beta.10

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.10
  - @ontrails/cli@1.0.0-beta.10
  - @ontrails/warden@1.0.0-beta.10
  - @ontrails/logging@1.0.0-beta.10
  - @ontrails/schema@1.0.0-beta.10

## 1.0.0-beta.9

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.9
  - @ontrails/cli@1.0.0-beta.9
  - @ontrails/schema@1.0.0-beta.9
  - @ontrails/warden@1.0.0-beta.9
  - @ontrails/logging@1.0.0-beta.9

## 1.0.0-beta.8

### Patch Changes

- Updated dependencies
  - @ontrails/schema@1.0.0-beta.8
  - @ontrails/cli@1.0.0-beta.8
  - @ontrails/core@1.0.0-beta.8
  - @ontrails/logging@1.0.0-beta.8
  - @ontrails/warden@1.0.0-beta.8

## 1.0.0-beta.7

### Minor Changes

- HTTP trailhead and OpenAPI generation.

  **http**: New `@ontrails/http` package — Hono-based HTTP connector. `trailhead()` derives routes from trail IDs, maps intent to HTTP verbs (read→GET, write→POST, destroy→DELETE), and maps error taxonomy to status codes. Returns the Hono instance.

  **schema**: Add `generateOpenApiSpec(topo)` — generates a complete OpenAPI 3.1 spec from the topo. Each trail becomes an operation with path, method, schemas, and error responses derived from the contract.

  **trails**: `trails survey --openapi` outputs the OpenAPI spec for any Trails app.

### Patch Changes

- Updated dependencies
  - @ontrails/schema@1.0.0-beta.7
  - @ontrails/warden@1.0.0-beta.7
  - @ontrails/cli@1.0.0-beta.7
  - @ontrails/core@1.0.0-beta.7
  - @ontrails/logging@1.0.0-beta.7

## 1.0.0-beta.6

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.6
  - @ontrails/warden@1.0.0-beta.6
  - @ontrails/cli@1.0.0-beta.6
  - @ontrails/logging@1.0.0-beta.6
  - @ontrails/schema@1.0.0-beta.6

## 1.0.0-beta.5

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.5
  - @ontrails/warden@1.0.0-beta.5
  - @ontrails/logging@1.0.0-beta.5
  - @ontrails/schema@1.0.0-beta.5
  - @ontrails/cli@1.0.0-beta.5

## 1.0.0-beta.4

### Major Changes

- API simplification: unified trail model, intent enum, run, metadata.

  **BREAKING CHANGES:**

  - `hike()` removed — use `trail()` with optional `crosses: [...]` field
  - `follows` renamed to `crosses` (matching `ctx.cross()`)
  - `topo.hikes` removed — single `topo.trails` map
  - `kind: 'hike'` removed — everything is `kind: 'trail'`
  - `readOnly`/`destructive` booleans replaced by `intent: 'read' | 'write' | 'destroy'`
  - `implementation` field renamed to `run`
  - `markers` field renamed to `metadata`
  - `testHike` renamed to `testCrosses`, `HikeScenario` to `CrossScenario`
  - `trailhead()` now returns the trailhead handle (`Command` for CLI, `Server` for MCP)

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.4
  - @ontrails/cli@1.0.0-beta.4
  - @ontrails/warden@1.0.0-beta.4
  - @ontrails/schema@1.0.0-beta.4
  - @ontrails/logging@1.0.0-beta.4

## 1.0.0-beta.3

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.3
  - @ontrails/cli@1.0.0-beta.3
  - @ontrails/warden@1.0.0-beta.3
  - @ontrails/logging@1.0.0-beta.3
  - @ontrails/schema@1.0.0-beta.3

## 1.0.0-beta.2

### Patch Changes

- Fix workspace dependency resolution in published packages. Now using bun publish
  which correctly replaces workspace:^ with actual version numbers.
- Updated dependencies
  - @ontrails/core@1.0.0-beta.2
  - @ontrails/cli@1.0.0-beta.2
  - @ontrails/logging@1.0.0-beta.2
  - @ontrails/warden@1.0.0-beta.2
  - @ontrails/schema@1.0.0-beta.2

## 1.0.0-beta.1

### Patch Changes

- Fix two blocking bugs from real-world migration:
  - Published packages now resolve correctly (workspace:^ instead of workspace:\*)
  - Error forwarding works across different success types (Err no longer carries phantom T)
- Updated dependencies
  - @ontrails/core@1.0.0-beta.1
  - @ontrails/cli@1.0.0-beta.1
  - @ontrails/logging@1.0.0-beta.1
  - @ontrails/warden@1.0.0-beta.1
  - @ontrails/schema@1.0.0-beta.1

## 0.1.1-beta.0

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.0
  - @ontrails/cli@1.0.0-beta.0
  - @ontrails/logging@1.0.0-beta.0
  - @ontrails/warden@1.0.0-beta.0
  - @ontrails/schema@1.0.0-beta.0
