---
description: How to run every test, run only the tests near your change, find slow tests, and keep a suite safe to run in parallel.
---

# Running Tests

| Command | What it runs | When to use it |
| --- | --- | --- |
| `bun run test` | The tests of every workspace, through Turbo | Before you push. CI runs the same command, and a pull request merges only when it passes |
| `bun run test:scripts` | The tests in `scripts/__tests__` | After you change a root script. The Governance job in CI runs it |
| `bun run test:changed` | The test files that reach your changes through relative imports | While you edit. It takes seconds unless the change reaches the slow tests of `apps/trails` |

`bun run test` skips a workspace when none of its inputs changed since its last pass. Turbo prints `cache hit` for it.

## Test only what you changed

`bun run test:changed` compares the checkout with the commit where your branch left `origin/main`, uncommitted edits included. Bun then picks the test files that import a changed file, directly or through other files.

It misses three kinds of tests, so a pass does not replace `bun run test`:

- Tests in another workspace. Bun does not follow an import such as `@ontrails/core`. A change in `packages/core` runs the tests in `packages/core`, and not those of the packages that use it.
- Tests that start a command or read a file instead of importing it.
- Tests that depend on configuration, such as `trails.config.ts` or a lockfile.

"No test files are affected" means that Bun found no such import. It does not mean that the change is safe.

## Parallel test files

The tests of the operator app, `apps/trails`, run in three processes: `bun test --parallel=3`. They were most of the time CI spent on tests, because many of them start the CLI or the TypeScript compiler. Each file gets its own process or a fresh global scope, so one file cannot see another's variables, environment or current directory.

The other workspaces run their files one after another. Turbo already runs several workspaces at once, and each finishes well before `apps/trails`. More processes there would only compete for the same cores. The Cloudflare adapter also limits how many tests run at once inside a file, with `--max-concurrency=2`, because each one starts a Workers runtime.

A passing file can still break when another runs beside it. The files share the disk, network ports and the processor:

- Make a directory of your own with [`testTempDir`](../../packages/test-support/README.md). If a fixture must be inside `apps/trails`, make one with a random name under `workspaceFixtureRoot`, from [`workspace-fixture-root.fixture.ts`](../../apps/trails/src/__tests__/workspace-fixture-root.fixture.ts). Remove your directory, never the shared one above it.
- Do not create files anywhere else in the repository. Some tests read all of it, and fail when a file disappears while they do. They skip `workspaceFixtureRoot`.
- Listen on port `0`, and read the port the system chose.
- Give a test that starts a process 60 seconds, not a limit just above its usual time. It takes several times longer when every core is busy.
- Give a suite whose tests are slow by nature a `--timeout` in its `test` script. A test that takes 12 seconds alone has taken 31 in the first minutes of a CI run, when every workspace is testing.
- Give a suite whose concurrent tests start processes a `--max-concurrency` near the number of cores. Bun starts 20 at once by default, and a test's time limit runs while it waits for a core. On four cores, the operator app's dry-run suite takes 54 seconds with 20 at once and 41 seconds with 4.
- Do not rerun a failed test with `--retry` to make it pass. Find what it shares.

Before you make another suite parallel, compare it with a serial run, and run it several times:

```bash
cd packages/warden
time bun test
time bun test --parallel=2
bun test --parallel=2 --rerun-each=3
```

## Find slow tests

Record how long each file takes, slowest first:

```bash
cd apps/trails
bun test --parallel=3 --max-concurrency=4 --timeout 60000 --timings=/tmp/trails-timings.json --update-timings
```

## Measurements

Measured on 2026-12-27 for `apps/trails`, with 1,734 tests in 112 files, on a four-core cloud machine with 16 GB of memory:

| Run | Time | Processor time | Memory above idle |
| --- | --- | --- | --- |
| Serial | 790 seconds | 1,153 seconds | 2.9 GB |
| Three processes | 352 seconds | 1,124 seconds | 4.5 GB |
| Four processes | 360 seconds | Not recorded | Not recorded |

Three files take half of the total: `regrade.test.ts`, `create.test.ts` and `warden.test.ts`. A fourth process saved nothing. In that run three tests also ran out of time, before their limits were raised.
