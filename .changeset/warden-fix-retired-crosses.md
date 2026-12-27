---
'@ontrails/warden': patch
---

`no-retired-cross-vocabulary` reports `crosses` only where a trail config declares it. The ordinary word in data keys, property reads, URLs, strings, and comments is no longer an error, and `warden --fix` never rewrites it. Keys in an object from the same file that a config spreads are reported for review, and so is a config key when the file also reads a `crosses` member, such as `play.crosses`. The fix also leaves these for review: quoted or shorthand config keys, configs that are named, wrapped in a type assertion, or passed to a `trail` function from elsewhere, `ctx.cross()` calls, unless `ctx` is the parameter of a trail implementation or is annotated as `TrailContext` from Trails, and `crossInput` names that a single-file rename cannot settle. In `.tsx` files, names such as `crossOrigin` and `CrossIcon` are not reported when they are JSX names, when they are members such as `image.crossOrigin`, or when the file does not use Trails.
