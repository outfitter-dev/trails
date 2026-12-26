---
'@ontrails/trails': minor
---

`trails release smoke --check packed-artifacts` now also creates an app from the packed packages and runs its CLI, typecheck, tests and Warden. The new `published-app` check does the same with the version published on npm; run it after a release. `all` does not include it. Both results list the package source, the version and the commands that passed.
