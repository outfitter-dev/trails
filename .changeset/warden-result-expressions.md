---
'@ontrails/warden': patch
---

`implementation-returns-result` now accepts every Result factory (`Result.combine`, `Result.fromFetch`, `Result.fromJson`, and `Result.toJson`), Results behind `as`, `satisfies`, or `!`, and `core.Result.ok(...)` from a namespace import of `@ontrails/core`. A raw value cast to `Result` is still reported.
