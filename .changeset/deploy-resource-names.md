---
'@ontrails/cloudflare': minor
---

`fromTrailsLock()` takes the app's `name` and puts it in the name of each R2 bucket, D1 database and queue. Without it, two apps in one Cloudflare account that use the same profile and resource ID get the same database. Pass it before the first deploy: `...fromTrailsLock({ name: 'my-app', profile: mode })`. An app that has already deployed keeps its current resources if it leaves `name` out, and starts with new, empty ones if it adds it.
