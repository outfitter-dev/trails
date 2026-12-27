---
description: How bun run check groups its checks, which ones must stay in order, and how to add one or read a failure.
---

# Root Check

`bun run check` runs the checks that span the repository. It starts three groups at the same time. The checks inside a group run one after another, in the order `package.json` lists them.

| Group | What it checks | Why these stay in order |
| --- | --- | --- |
| `check:code` | Lint, ast-grep rules and Ropes | `lint` and `ropes:check` both build `packages/oxlint-plugin/dist`, and both load it |
| `check:contracts` | Input type cost, dependencies, docs, reference pages, agent guidance, Skillset output, Regrade and lock round-trip | The type cost and snippet checks write to `.trails-tmp/`, the Skillset check writes to `.skillset/cache/`, and `regrade:audit` reads the whole checkout |
| `trails:check` | Warden, over the whole repository | It takes longer than any other check, so it has a group to itself |

No check in one group reads a file that another group writes. Everything else the checks write goes to the system temporary directory or the Trails state home.

`check` does not run the tests, `typecheck` or the build. CI does not call `check`. It has its own jobs in `.github/workflows/ci.yml`, so a check you add here does not run in CI until you add it there too.

## Read a failure

Each line starts with the name of its group. A failed check stops the rest of its own group. The other groups still finish, so one run can show a failure from each group.

`script "docs:links" exited with code 1` names the check that failed. Run that check alone, such as `bun run docs:links`, while you fix it.

## Add a check

1. Add the check to a group in `package.json`, not to `check` itself.
2. If it writes inside the checkout, use a directory that Git ignores, such as `.trails-tmp/`. Then look for any check that reads that directory or writes to it, and use the same group.
3. If it reads what another check writes, put it later in the same group.
4. Otherwise, choose the group that finishes first.
5. Add its name to `scripts/__tests__/root-check.test.ts`. That test fails when a check is missing from the groups or listed twice.

Avoid a fourth group unless you measure a gain. The three groups already use about four cores, and a machine that is too busy makes the timed checks unreliable.

## Measurements

Measured on 2026-12-27 on a four-core cloud machine with 15 GB of memory:

| Run | Time | Memory |
| --- | --- | --- |
| One check at a time | 147 seconds | 1.2 GB, the largest single check |
| Three groups | 74, 82 and 86 seconds | 2.2 GB, every process together |
