---
description: How to test another repository against unreleased Trails packages, and how to return it to the published ones.
---

# Fieldwork Profiles

Fieldwork means running unreleased Trails packages in a real application. `bun run fieldwork:profile` switches a repository between three sources for its `@ontrails/*` packages, without edits to `package.json` by hand:

| Profile | Command | Packages come from |
| --- | --- | --- |
| `local` | `bun run fieldwork:profile local --root ../radio` | Tarballs packed from this checkout |
| `published` | `bun run fieldwork:profile published --root ../radio` | npm, within the ranges the repository declares |
| `published` with a version | `bun run fieldwork:profile published --root ../radio --version latest` | npm, with the declared versions moved to that one |

Run the command from the Trails checkout. It prints the previous profile, the next one, and each value that changes. It writes nothing to the repository until you add `--apply`, which also runs `bun install` there. It reads `dependencies`, `devDependencies`, `optionalDependencies` and Bun catalogs, in the root and in every workspace. A package named only as a peer comes from the same tarballs, but its range stays as it is. With `--version`, it also removes every other `@ontrails/*` override, because a pin would hide the version you asked for.

A manifest that changes is written with its own indentation, but a short array on one line can become several lines. `restore` brings back the original text.

## Test unreleased packages

1. Preview the change, then apply it:

   ```sh
   bun run fieldwork:profile local --root ../radio
   bun run fieldwork:profile local --root ../radio --apply
   ```

2. Run the repository's own checks, and its commands such as `bunx trails warden`.
3. Run the `Roll back with` command that step 1 printed.

The `local` profile adds top-level `overrides` and leaves the declared ranges alone. One tarball is not enough, because its `@ontrails/*` dependencies would still come from npm. So the profile overrides every Trails package that the repository can install, together with `@ontrails/trails` and `@ontrails/warden`.

An override installs nothing by itself. If the repository does not declare `@ontrails/trails` or `@ontrails/warden`, the output says how to add it. Bun takes it from the same tarballs.

The overrides hold paths on your machine. Do not commit `package.json` or `bun.lock` while the `local` profile is active.

## Choose what to pack

The command packs the checkout as it is, uncommitted changes included. `--ref <commit, branch or tag>` packs that commit instead, and does not touch the checkout. `--trails <dir>` packs another checkout.

Packed packages stay in `~/.cache/trails-fieldwork/packs/`, in a directory named after the commit. A checkout with uncommitted changes gets its own directory for each state, because Bun does not read a tarball again when its path stays the same. You can delete the directory when no repository uses it.

## Go back

`restore` undoes the last applied profile. It writes back the exact manifests and lockfile from before, then runs `bun install`. Repeat it to undo earlier ones.

If you edited `package.json` or `bun.lock` in between, for example with `bun add`, `restore` stops and names the files. Use `published --apply` then, which removes only the local overrides and brings back the Trails pins that they replaced. The pins come from the restore history in the cache directory.

A repository with a workspace pattern other than a path or `packages/*`, or one that links a Trails checkout through `workspaces`, or that pins Trails packages through `resolutions`, nested overrides or an `npm:` alias, is refused with the entry to change.
