---
description: Set up, check, and ship a Trails app on Cloudflare Workers with `trails deploy`. Use when creating or preparing a Trails app for deployment, converting a Wrangler setup, reading `trails deploy check` findings, choosing portable or Cloudflare-only resources, or deciding who signs in and approves a deploy.
license: MIT
metadata:
  skillset.schema: "1"
  version: 0.4.2
name: trails-deploy
---

# Deploy a Trails App

`trails.lock` records what an app needs from its host: resources by role, triggers, host shape, and secret names. The deploy commands compare those facts with what the provider can run and with what was built. Cloudflare is the only provider today.

## Workflow

1. **Set the app up.** Use the command that fits, and add `--dry-run` to see the plan first.

   ```bash
   # A new app
   trails create my-app --deploy cloudflare --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
   # An app that exists
   trails add deploy cloudflare --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
   ```

   Both write a Worker entry, `cloudflare.config.ts`, and a `deploy` script. `add deploy` keeps files the app already has and converts a Wrangler setup with `cf migrate`. Read its `guidance`: that is what it left for the owner.

2. **Follow `nextCommands`.** With `--json`, or over MCP, both commands return the steps that remain. Run each `command` in its `cwd`. When `needsPerson` is true, stop and hand the command to the person. Two limits apply:
   - After a dry run the list is only a preview. Run nothing from it.
   - The last command deploys with no profile, to the Worker without a suffix. When a profile such as `staging` comes first, skip that command and use step 4.

3. **Check.** Run this step and the next from the app's directory, or from the workspace root with `--app <id>`. After `trails create my-app`, that is `my-app`, not the directory you created it from. Run `trails deploy check --provider cloudflare`, and fix findings in the app or in `cloudflare.config.ts`, then compile again. After `cf build --mode <profile>`, add `--profile <profile>` to compare that build with the lock too.
4. **Ship, with approval.** `trails deploy` checks, builds, checks the build, and ships it.

   ```bash
   trails deploy --provider cloudflare --profile staging --permit '{"actors":[],"id":"local-dev","scopes":["deploy:write"]}'
   ```

   A profile is a `cf` mode. `--dry-run` runs the first check and lists the commands without running them.

## What Needs a Person

- `bunx cf auth login` opens a browser and grants account access. Ask the person to run it. In CI, `cf` takes credentials from the environment.
- A deploy changes a live service. Ask before each one, and name the app and the profile.

The permit in these examples is a local development permit. It says what the command may do, not that the person agreed.

## Do Not Call `cf deploy` Directly

`cf deploy` ships whatever was built. `trails deploy` ships only a build that passed the check, so a missing binding, cron, queue consumer, or secret stops it first.

If you need a `cf` flag that Trails does not pass, run the same steps yourself, with one profile throughout:

```bash
cf build --mode staging
trails deploy check --provider cloudflare --profile staging
# Only after the check passes and the person agrees
cf deploy --prebuilt --mode staging
```

Leave out `--mode` and `--profile` for a deploy with no profile. The check rejects a build that was made for another one.

## Portable or Cloudflare-Only Resources

- Prefer a resource by role: `kv` from `@ontrails/kv`, `blob` from `@ontrails/blob`, or `queueProducer` from `@ontrails/queue`. The app stays portable. Connect each one in the Worker's `resources: (env) => ({ ... })`, and name its binding in the overlay so the lock and the check know it:

  ```typescript
  export const trailsOverlays = [
    deployOverlay,
    createCloudflareOverlay({}, { bindings: { flags: 'FLAGS' } }),
  ];
  ```

- Use a native resource, such as `cloudflareR2` or `cloudflareD1`, only for an API the role does not cover. The check lists it as locked to Cloudflare. That is a choice, not an error.

## Requirements

- `cloudflare.config.ts` loads in Node, not Bun. `cf` 1.4 needs Node 22.19 or later.
- `trailsOverlays` exports a deploy overlay from `@ontrails/deploy` and one from `@ontrails/cloudflare`. Without them the lock has no deploy facts.
- Compile after any change to resources, triggers, or overlays. The check reads the lock, not the source.
- Schedules must be in UTC and must not name a day of the week.
- The generated Worker lists trails that need a permit in `exclude`. Pass `resolvePermit` before serving them.

## Must Not

- Do not run `cf auth login`, a deploy, or a migration of live data without the person's agreement.
- Do not write account IDs, tokens, or secret values into the app or `cloudflare.config.ts`. The lock records secret names only.
- Do not edit the build output in `.cloudflare/` to pass a check. Fix the source and build again.
- Do not hand-edit `trails.lock`.

## Read More

- [Ship on Cloudflare](https://github.com/outfitter-dev/trails/blob/main/docs/guides/ship-on-cloudflare.md) walks one app from setup to deploy, with permits, secrets, schedules, MCP, static files, and CI.
- [Cloudflare bindings](https://github.com/outfitter-dev/trails/blob/main/docs/surfaces/cloudflare.md) covers KV, blob, and queue bindings, their limits, and migration from native resources.
