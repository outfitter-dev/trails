---
'@ontrails/testing': minor
---

Breaking: `createCliHarness` now returns the exit code the real CLI returns, such as `2` for `NotFoundError`, instead of `1` for every trail error. `testComposes` with a `trails` map now returns `NotFoundError` when a trail composes one that is not in the map, instead of an empty success. Update tests that expected the old exit code, and add the missing trails to the map.
