---
'@ontrails/client': patch
'@ontrails/cloudflare': patch
'@ontrails/config': patch
'@ontrails/topography': patch
'@ontrails/warden': patch
---

Fix README examples that did not typecheck against the published packages. `resolve({ profile, env, cwd })` and `registerConfigState()` in `@ontrails/config` now accept `undefined` for their optional fields, so `profile: process.env.TRAILS_ENV` compiles under `exactOptionalPropertyTypes`.
