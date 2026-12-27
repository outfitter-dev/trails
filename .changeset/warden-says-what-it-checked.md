---
'@ontrails/warden': minor
'@ontrails/trails': minor
---

Make Warden fail when it had nothing to check, and report what it missed.

**Breaking:** `trails warden`, the `warden` command and `runWardenCommand` now fail when they find no app or when a checked app has no `trails.lock`. Both used to pass, and the missing lock passed with `--ci` too. Compile the app with `trails compile` and commit its `trails.lock`. For a package that holds trails but no app, run Warden with `--depth project`. `--pre-push`, which stops at that depth, is unchanged. `--adapter-check` without `--depth` only warns about a missing app.

`fires-declarations` reports `ctx.fire(signal)` when the signal is imported and the trail does not declare it. Add the signal to the trail's `fires` array.

`implementation-returns-result` no longer reports a result taken out of a batch, as in `const [first] = await ctx.compose([...])`.

A topo that fails validation is reported once, under `topo-load`, with each issue. It used to appear as one error for every topo rule.

`Docs:` lines link to the Trails repository instead of naming a path that an app does not have. A link's `url` is now used before its `path` when a report prints both.
