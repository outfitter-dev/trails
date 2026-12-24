---
'@ontrails/core': minor
---

Derive dry-run support from resources. A resource can define `dryRun`, which returns the instance a dry run uses, and `access`, which marks one that only reads. A trail that writes supports dry run when every resource it declares is readonly or has a `dryRun`, and every trail it composes supports it too. An authored `dryRun` on the trail still wins. Composed trails share one dry-run instance per resource, signals are held, and the root span carries `trails.dry_run`. `ctx.compose` accepts `{ dryRun: true }`, fork version entries accept `dryRun`, and `deriveDryRunSupport` reports why a trail does not support it. `offersDryRun` tells a surface whether to offer callers a dry run of a trail.

Breaking: a dry run of a trail that does not support it now returns a `ValidationError` before any resource is created. Before, the trail ran and made its changes. See the dry-run support migration guide.
