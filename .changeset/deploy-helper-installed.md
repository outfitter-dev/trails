---
'@ontrails/cloudflare': patch
'@ontrails/config': minor
'@ontrails/deploy': patch
---

`cf` can load `cloudflare.config.ts` in an app that installs `@ontrails/cloudflare` from npm. `cf` reads the config in Node, which does not run TypeScript from `node_modules`, so `@ontrails/cloudflare/deploy` now gives Node a JavaScript copy. The helper's source also typechecks in an app that does not set `allowImportingTsExtensions`.

An app module that exports `deployOverlay` now bundles for a Worker. `@ontrails/deploy` reads secret names through the new `@ontrails/config/secret-fields` entry, which needs no Node modules.
