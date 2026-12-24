---
'@ontrails/warden': patch
---

`no-retired-cross-vocabulary` reports `crosses` only where a trail config declares it. The ordinary word in data keys, property reads, URLs, strings, and comments is no longer an error, and `warden --fix` never rewrites it. Quoted or shorthand config keys, and `crossInput` names that a single-file rename cannot settle, are reported for review.
