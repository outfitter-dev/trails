---
'@ontrails/client': minor
---

`@ontrails/client` no longer installs `@ontrails/topography`, `@ontrails/source` or the native `oxc-parser` in every app that calls trails. `@ontrails/topography` is now an optional peer.

If your code imports `@ontrails/client/generate` directly, add `@ontrails/topography` to your dependencies. `trails client generate` works as before.
