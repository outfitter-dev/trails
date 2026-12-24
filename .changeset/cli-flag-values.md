---
'@ontrails/commander': minor
'@ontrails/testing': minor
---

Breaking: values passed to an array flag with fixed choices, such as `--mode a`, now replace the field's default instead of adding to it. Pass the default values too if you relied on both. A blank value for a number flag is now an error instead of `0`.

A field such as `noCache` can be set with `--no-cache`, and `--ids 1 2 3` keeps every number. `createCliHarness` follows the same rules.
