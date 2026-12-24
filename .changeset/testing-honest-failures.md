---
'@ontrails/testing': patch
---

Return the exit code the real CLI returns from `createCliHarness`, such as `2` for `NotFoundError`, instead of `1` for every trail error. `testComposes` with a `trails` map returns `NotFoundError` when a trail composes one that is not in the map, instead of an empty success. Update tests that expected the old values.
