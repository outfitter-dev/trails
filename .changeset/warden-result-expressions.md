---
'@ontrails/warden': patch
---

`implementation-returns-result` now accepts every Result factory (`Result.combine`, `Result.fromFetch`, `Result.fromJson`, and `Result.toJson`), Results behind `as`, `satisfies`, or `!`, and `core.Result.ok(...)` from a namespace import of `@ontrails/core`. An implementation that declares a `Result` or `Promise<Result>` return type is accepted as declared, because the compiler checks it. Elsewhere, a raw value cast to `Result` is still reported.
