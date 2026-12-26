---
'@ontrails/core': patch
---

A singleton resource stays a singleton when the composing trail declares one of its dependencies. Before, if a trail declared resource `pool` and composed a trail that used `cache`, which depends on `pool`, then `cache` was created and disposed again on every `ctx.compose()` call and lost its state between calls. An instance the composing trail resolved is now recognised as the cached singleton it is. A dependency the caller overrides still gives dependents that are built for that run only.
