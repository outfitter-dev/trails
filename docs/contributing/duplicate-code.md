---
description: How to find code that was copied between packages, and how to decide whether a copy is a problem.
---

# Duplicate Code

Two functions with the same body and different names pass every other check here. `jscpd` finds them by comparing the shape of the code. It is an audit: it lists copies, and it never fails a build.

| Command | What it lists | When to run it |
| --- | --- | --- |
| `bun run clones:audit` | Every copy in the repository | When you audit a package or plan a cleanup |
| `bun run clones:new` | Only the copies your branch adds | Before you open a pull request that adds a helper |

Both take about a second. To see only some paths, name them:

```bash
bun run clones:audit packages/http adapters/cloudflare
```

This finds copies among those paths only. A copy that also lives somewhere else is not listed.

## Read the report

```text
Clone found (typescript, renamed)
 - adapters/cloudflare/src/env.ts [125:1 - 147:14] (23 lines, 117 tokens)
   packages/http/src/build.ts [1134:1 - 1153:9]
```

`renamed` means the code matches after you ignore the names. Without it, the names match too.

`clones:new` compares each copy with the ones on `main` by its exact lines. An edit beside an old copy can move its edges, and then the old copy is listed as new. Check that your branch changed the lines before you act on it.

## Decide what a copy means

A match shows that two places look alike. It does not show that they should be one place. Read both before you change anything, and ask:

1. **Do both state the same fact?** If one changes and the other must change too, the copy can drift. Move it to the package that owns the fact and import it. [Package Ownership](./package-ownership.md) helps you choose.
2. **Do they only look alike?** CLI, MCP and HTTP each build their options in a similar way because surfaces are peers. Warden rule wrappers share a shape because each one declares its own rule. Leave these alone.
3. **Would sharing cost more than the copy?** A new export between packages is a public promise, and a new dependency has its own weight. A few stable lines can stay copied.

When a copy is real drift, open an issue that names both places and says what goes wrong when they differ. "The code is similar" is not a finding.

## What it covers

`.jscpd.json` holds the settings. The audit reads the source in `packages`, `adapters`, `apps` and `scripts`. It leaves out tests, fixtures, build output and the example apps, which repeat code on purpose.

It reports a copy of at least 12 lines and 100 tokens. Lower limits mostly add option objects and schemas that surfaces repeat by design.

On 2026-12-27 it listed 125 copies: 3,575 lines, or 1.5% of the source. About a quarter were across packages, and those are the ones to read first. Compare a later run with these numbers to see the direction. They are not a target.

## Why it does not block a pull request

Most matches need a person to judge them, so a gate would fail on code that is fine. If one kind of copy keeps coming back and is always wrong, write a [Warden rule](./warden-rules.md) for it instead.
