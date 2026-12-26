---
'@ontrails/config': patch
---

An app that uses `env` or `secret` from `@ontrails/config` now bundles for a Worker without `nodejs_compat`. The package declares that it has no import side effects, so a bundler leaves out the config file loaders and their Node modules.
