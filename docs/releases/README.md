---
description: Index of the Trails release docs, covering version upgrade guides, the procedures release owners follow, and dated records of past releases.
---

# Releases

This section holds three kinds of page: guides for moving an app between release lines, procedures for publishing Trails, and records of earlier releases.

For the full list of changes in a version, read the `CHANGELOG.md` in the package you use. For a change to one contract or name, use the [migration index](../migration/README.md).

## Where to begin

If you maintain an app on the 1.0 beta line, read [Migrate to 0.x](migrate-to-0x.md). If you are publishing Trails, read the [Stable Cutover Runbook](stable-cutover.md). Everyone else can skip this section.

## Pages

### Move an app between release lines

- [Migrate to 0.x](migrate-to-0x.md): move package versions from the 1.0 beta line to `0.2.0` with the temporary bridge.
- [Beta 15 to Beta 19](beta15-to-beta19.md): change and verify an app that is still on the beta line. It predates the current lock layout.

### Publish Trails

- [Stable Cutover Runbook](stable-cutover.md): publish a normal release to `latest`, verify it, and recover from a partial publish.
- [Release Rules Check](release-rules-check.md): check that a branch declares its release intent before its pull request leaves draft.
- [Skillset Plugin Release Runbook](plugin-release.md): refresh, test and hand off the Trails agent plugins.

### Historical records

These pages describe a past moment. Their commands and names may no longer work, so do not use them as current instructions.

- [Beta 14](beta14.md): see what the beta 14 release changed.
- [Beta 15](beta15.md): see what the beta 15 release planned to change and how to move from beta 14.
- [Historical Beta Channel Policy](beta-channel-policy.md): see how the retired beta channel worked.
- [Wayfinder V0](wayfinder-v0.md): see what the first Wayfinder release included and left out.
- [Trailheads release notes](surface-trailheads.md): see how MCP trailheads were prepared for release.
- [Trails Plugin 0.4.0](trails-plugin-0.4.0.md): see the verified contents of the plugin release that split contributor guidance out.
- [v1 Vocabulary Reset](v1-vocabulary-reset.md): see the order, limits and evidence of the v1 renames.
