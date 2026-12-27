---
description: How to add, update and review the packages Trails depends on, and what to do when a duplicate, license or advisory check fails.
---

# Dependencies

This guide is for anyone who changes `bun.lock`. It uses the package manager built into the pinned Bun, so every command works from a clean checkout after `bun install --frozen-lockfile`.

| Command | What it does | Where it runs |
| --- | --- | --- |
| `bun run deps:check` | Fails on a duplicate version Bun can remove, or on a license nobody has reviewed | `bun run check` and the Governance job in CI |
| `bun run deps:audit` | Lists high and critical advisories in production dependencies | By hand, when you change dependencies and before a release |

`deps:check` depends only on files in the checkout, so it fails only when a change causes it. `deps:audit` asks the npm registry, so a new advisory can appear on a day when nobody changed anything. That is why it does not block pull requests.

## Add, update or remove a package

Name the workspace instead of editing its `package.json` by hand:

```bash
bun add --filter @ontrails/http <package>
bun update --filter @ontrails/http <package>
bun remove --filter @ontrails/http <package>
```

`commander` and `zod` have one shared version, in `catalog` in the root `package.json`. A workspace refers to it as `catalog:`. To move every workspace at once, change the version there and run `bun install`. Add a package to the catalog when several workspaces must use the same version.

After the change:

1. Run `bun run deps:check` and `bun run deps:audit`.
2. Run `bun run scaffold-versions:check`. Some versions here also go into the apps that `trails create` writes.
3. Look at what moved, as described next.

## Review a change to `bun.lock`

Read the list of changed packages first:

```bash
git diff origin/main -- bun.lock
```

Then compare what was published. This downloads both versions and shows how the files differ:

```bash
bun pm diff picomatch@4.0.4 picomatch@4.0.7 --stat
bun pm diff picomatch@4.0.4 picomatch@4.0.7
```

Look for a new install script, a new dependency, and code that the release notes do not explain. Do this for each package that Trails apps install. For a development tool, the `--stat` view is usually enough.

## Duplicates

When `deps:check` reports a duplicate, two versions are locked where one would do. Run `bun dedupe`, review the diff, and commit it. Bun only picks versions already in the lockfile that fit every declared range, so it does not bring in anything new.

`bun dedupe --dry-run` prints the same list without writing.

## Licenses

`scripts/check-dependency-licenses.ts` lists the licenses reviewed for packages that Trails apps install with Trails. The check reads the production dependencies of every workspace, which includes the example apps.

When it reports a package, read that package's license file. The label in `package.json` can be wrong.

- If the license is permissive and already common, add it to `REVIEWED_LICENSES`.
- If only this package is acceptable, add its exact version and license to `REVIEWED_PACKAGES`. The next version needs a new review.
- If the license restricts how someone can ship their app, ask the release owner before you merge.

The release owner owns this list. To produce the full inventory for a release or a request, run:

```bash
bun pm licenses --prod --json > licenses.json
```

The inventory describes the packages installed on your machine. A package that installs only on another platform is not in it.

## Advisories

Run `bun run deps:audit`. When it reports something:

1. Run `bun audit fix --dry-run` to see which packages would move.
2. Run `bun audit fix`. It stays inside the declared ranges.
3. If the fix is outside the range, upgrade that package on its own branch, because the API may have changed.
4. Add a changeset when the package belongs to a published workspace. Apps get the fix only from a release.

No workflow runs `bun audit fix`. Every lockfile change gets an independent review before it merges, from a person or from an agent session that did not write the change. For development tools as well, and for lower severities, run plain `bun audit`.

To accept an advisory that does not affect Trails, pass `--ignore <advisory>` in the `deps:audit` script and give the reason in the pull request.

## Install scripts

Bun runs a dependency's install script only when `trustedDependencies` in the root `package.json` names the package. That list replaces Bun's built-in one. It holds two packages:

- `@ast-grep/cli` puts the binary for your platform in place.
- `lefthook` installs the Git hooks, except in CI. An existing hook moves to `<hook>.old`. When that name is taken, Lefthook leaves the hook alone and stops, so the other hooks may be missing too. When `core.hooksPath` is set in the clone, it installs nothing. Bun hides both messages, so run `bunx lefthook install` if a hook does not run.

`bun pm untrusted` lists the scripts that were blocked. `esbuild` and `workerd` appear there on purpose: both work without their scripts here, because they find the platform package on their own. Add a package to `trustedDependencies` only when it fails without its script, and read the script first.

Two related Bun settings stay at their defaults. `ignoreScripts` would also stop the two scripts above. `nativeDependencies` replaces a list that already covers `esbuild`, the one package here that needs it.
