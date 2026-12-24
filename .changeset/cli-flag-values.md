---
'@ontrails/commander': patch
'@ontrails/testing': patch
---

Read flag values as typed. A field such as `noCache` can be set with `--no-cache`. `--ids 1 2 3` keeps every number. A blank value for a number flag is an error instead of `0`. Values for an array flag replace its default instead of adding to it, so pass the default values too if you relied on both. `createCliHarness` follows the same rules.
