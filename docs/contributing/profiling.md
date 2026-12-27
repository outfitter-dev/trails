---
description: How to write Markdown CPU, heap and bundle reports for the Trails CLI, compare two of them, and share one safely.
---

# Profiling

`bun run profile` measures the Trails CLI and writes Markdown reports that a person or an agent can read and search. It runs only when you ask for it. No other command, check or CI job profiles anything.

| Question | Command | Report |
| --- | --- | --- |
| Where does a command spend its time? | `bun run profile cpu warden --ci` | `profile.md`: hot functions, call tree |
| What does a command hold in memory when it exits? | `bun run profile heap warden --ci` | `profile.md`: largest types, objects and what retains them |
| What makes the CLI bundle large? | `bun run profile bundle` | `summary.md`: size by package. `modules.md`: every module and what imports it |

For `cpu` and `heap`, everything after the kind goes to the Trails CLI. Good starting points are:

- `--version`, for the cost of starting the CLI
- `release check`, for the release path
- `warden --ci`, for a long check over the whole repository

Each run gets its own folder in `.trails-tmp/profiles/`, which Git ignores. The command prints the path. Do not commit a profile, because its numbers belong to one machine. A heap profile of the CLI is about 50 MB, so delete the folder when you are done.

## Read a report

Bun writes the profiles in tables, so `grep` works well on them. Start with these sections:

- CPU: `Hot Functions (Self Time)`, then `Call Tree (Total Time)` to see what called them. A row for `[native code]` near the top is often module loading.
- Heap: `Top 50 Types by Retained Size`, then `Retainer Chains`.
- Bundle: `summary.md` first, then search `modules.md` for a package to see what imports it.

A profile covers one process. If the command starts others, such as `bun test`, their work is missing. Run Bun's flags on that process instead: `bun --cpu-prof-md --cpu-prof-dir=.trails-tmp/profiles <file>`. That form keeps full paths in the report.

## Compare before and after

For the bundle, run the command on each commit and compare the summaries:

```bash
diff <before>/summary.md <after>/summary.md
```

The same source and lockfile give the same summary. `modules.md` can list importers in a different order from run to run, so do not compare it with `diff`. The bundle uses the same options as the release build, without the native packages that the release copies beside it.

For CPU time, run each side several times on the same idle machine. Compare the share of time a function takes before you compare milliseconds. One sample cannot show a small gain. Nothing here is a CI gate, because these numbers change from one machine to the next.

## Share a report

The command replaces the path of your checkout and your home folder. Read the rest before you attach a report to an issue:

- **Heap profiles contain property names.** String values and environment variables are not written out. But a value used as an object key is a name, so a token or an email address used as a key appears in the report. Profile with test data, and search the report for anything private.
- **CPU profiles contain function names and file paths**, including paths outside this repository if the command loaded code from there.
- **Bundle reports contain module paths and package versions.**

For an issue, copy the tables that support your point and name the commit, the command and the machine. Attach a whole report only when someone needs to search it.
