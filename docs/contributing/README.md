---
description: House guides for changing the Trails repository, covering code, docs, agent guidance, generated files and local setup.
---

# Contributing to Trails

These guides are for people and agents working on the Trails repository itself. They describe how to preserve the framework's doctrine, code shape, and maintenance discipline while changing the project.

If you are building an app with Trails, start with the user-facing docs in [`docs/`](../index.md). If you are changing Trails, use the house guides listed under [Pages](#pages).

## Where to begin

Prepare a checkout with [Bun setup](#bun-setup), then read [Codebase Navigation](./codebase-navigation.md) to find the code you need and [Code Standards](./code-standards.md) before you change it. Before a pull request leaves draft, read [Release Rules Check](../releases/release-rules-check.md).

## Pages

### Change the code

- [Codebase Navigation](./codebase-navigation.md): find your way around the repository, its source-of-truth locations and generated files, and navigate by symbol.
- [Code Standards](./code-standards.md): follow the rules for TSDoc, source anchors, escape-hatch criteria and code shape.
- [Package Ownership Map](./package-ownership.md): find which package should own a cross-cutting capability, using the current natural-altitude map and proposed extractions.
- [Script Graduation](./script-graduation.md): decide when root-script behavior must graduate into a Trails concept, using the binding vocabulary (native binding, adapter binding, adapter seam).
- [Permit and Write Coverage](./permit-and-write-coverage.md): add a case when a change affects who may run a trail or what it writes.
- [Scaffold Completion](./scaffolds.md): check that a starter compiles, integrates at runtime, writes files safely and is covered by the add family.
- [Warden Rules](./warden-rules.md): author and audit durable Warden and repo-local correctness rules.
- [Repo-local Oxlint plugin](../../packages/oxlint-plugin/README.md): see which hygiene rules apply only to this repository, and when to use Warden instead.
- [Test support](../../packages/test-support/README.md): make temporary directories that Bun removes when a test ends, or keep one to look at it.
- [Duplicate Code](./duplicate-code.md): find code copied between packages, and decide whether a copy is a problem.
- [Root Check](./root-check.md): add a check to `bun run check`, or read a failure from its parallel groups.
- [Dependencies](./dependencies.md): add or update a package, review a lockfile change, and fix a duplicate, license or advisory report.
- [Fieldwork Profiles](./fieldwork-profiles.md): test another repository against unreleased Trails packages, and return it to the published ones
- [Running Tests](./running-tests.md): run every test or only those near your change, find slow tests, and keep a suite safe to run in parallel.
- [Profiling](./profiling.md): see where a Trails command spends its time and memory, and what makes the CLI bundle large.
- [Example Apps](./example-apps.md): change the apps in `examples/`, or add another, without breaking what each one must prove.

### Write the docs and agent guidance

- [Language Styleguide](./language-styleguide.md): write about Trails concepts precisely.
- [Documentation Validation](./documentation-validation.md): generate and check the docs, give every page an owner, and account for moved pages.
- [Agent Guidance Ownership](./agent-guidance-ownership.md): find the canonical owner, audience and compatibility name of each piece of agent guidance, and the generated Skillset package boundaries.

### Coordinate changes

- [Stacked Pull Requests](./stacked-pull-requests.md): build, restack, fix and merge dependent pull requests, with or without `gh stack`.
- [Subagent Briefs](./subagent-briefs.md): brief a subagent so its findings can be checked.

### Recover generated files

- [Trails Lock Recovery](./trails-lock-recovery.md): regenerate `trails.lock` after a conflict.
- [Skillset Lock Recovery](./skillset-lock-recovery.md): regenerate `skillset.lock` after a conflict.

### Maintainer records

These pages record completed or dated work. The qualification pages are evidence for the versions they name, not for the current `.bun-version` pin.

- [Bun 1.4 Compatibility Record](./bun-14-compatibility.md): see how each Bun 1.4 behavior change affects Trails, and which test covers it.
- [Bun 1.4.4 Test Qualification](./bun-144-test-qualification.md): see the measured serial, bounded parallel, compatibility-pattern and coverage results.
- [Bun 1.4.4 Surface Qualification](./bun-144-surface-qualification.md): see the HTTP, CLI, MCP stdio and disposable SQLite migration regression evidence.
- [Turbo 2.11 Qualification](./turbo-211-qualification.md): see the task graph and cache evidence behind the Turbo 2.11 upgrade.
- [v1 Vocabulary Transition Workflow](./v1-vocabulary-transition-workflow.md): see how each v1 vocabulary family was moved with Regrade.

## Release rules

The [Stable Cutover Runbook](../releases/stable-cutover.md) and [Release Rules Check](../releases/release-rules-check.md) cover release rules, branch-local release intent and public trail contract release facts. They belong to the [releases index](../releases/README.md).

The split is intentional: framework concepts stay in the public docs, while repo maintenance standards live here.

## Bun setup

The oldest Bun that Trails packages support is 1.4.0. The root `package.json` records it as `engines.bun`. The published packages do not declare it, so an install on an older Bun gives no warning. Repository checkouts use the `.bun-version` pin, also declared by the root `packageManager`. Remote bootstrap uses strict mode and requires that exact version. Local compatible mode accepts the pinned patch or a newer patch in the same major/minor line; it does not accept older patches.

Run `./scripts/bootstrap.sh repo` to prepare a checkout. The shell entrypoint repairs a missing or incompatible Bun to the pin before dispatch; the repo bootstrap then enforces the host's policy and installs dependencies with the frozen lockfile. `./scripts/bootstrap.sh doctor` diagnoses the environment without installing or repairing Bun.

`bun.lock` is lockfile version 2, which Bun 1.4 introduced. Bun keeps the version it finds, so an ordinary install neither upgrades nor downgrades it. Do not delete the file to regenerate it: a fresh resolution moves many packages at once. When a change to it is unexpected, compare the resolved packages, not only the text.

`bunfig.toml` sets Bun's isolated linker, so a workspace can import only what it declares, plus what the root `package.json` declares. An import of anything else fails. Bun already chose this linker from the lockfile, and the setting keeps a new lockfile from changing it. To undo the choice, set `linker = "hoisted"` and reinstall.

Bun's global store stays off. On this repository it saved about 25 milliseconds on a warm install and almost no disk space, because Bun already links each package file to its cache. It would also make every checkout on a machine share one copy of each package.

Root `@types/bun` and generated scaffold dependency metadata use the Bun 1.4 type line. After changing dependency versions, run `bun run scaffold-versions:sync`, then `bun run scaffold-versions:check`. The sync also keeps each version it replaces, so a rerun of `trails create` can upgrade a version Trails wrote and leave one the author chose.

Rerunning `trails create` upgrades the prior generated `@types/bun` range `^1.4.3` to the current scaffold default in standalone and workspace apps. Dry-run previews leave the project unchanged. Customized ranges and other historical pins remain conflicts; review those choices explicitly before rerunning.
