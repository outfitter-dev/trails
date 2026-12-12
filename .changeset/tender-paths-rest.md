---
'@ontrails/config': minor
'@ontrails/topography': patch
'@ontrails/trails': patch
'@ontrails/warden': patch
---

Add XDG user-scoped private config resolution and atomic owner-only writes, and move source-parsed workspace inspection to the build-time `@ontrails/config/workspace` entrypoint so runtime bundles stay AST-free.
