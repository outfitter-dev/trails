---
description: Index of the Trails release docs, covering version upgrade guides and the procedures release owners follow.
---

# Releases

This section holds two kinds of page: guides for moving an app between release lines, and procedures for publishing Trails.

For the full list of changes in a version, read the `CHANGELOG.md` in the package you use. For a change to one contract or name, use the [migration index](../migration/README.md).

## Where to begin

If you maintain an app on the 1.0 beta line, read [Migrate to 0.x](migrate-to-0x.md). If you are publishing Trails, read the [Stable Cutover Runbook](stable-cutover.md). Everyone else can skip this section.

## Pages

### Move an app between release lines

- [Migrate to 0.x](migrate-to-0x.md): move package versions from the 1.0 beta line to `0.2.0` with the temporary bridge.

### Publish Trails

- [Stable Cutover Runbook](stable-cutover.md): publish a normal release to `latest`, verify it, and recover from a partial publish.
- [Release Rules Check](release-rules-check.md): check that a branch declares its release intent before its pull request leaves draft.
- [Skillset Plugin Release Runbook](plugin-release.md): refresh, test and hand off the Trails agent plugins.

Records of past releases are in the [archive](../archive/README.md).
