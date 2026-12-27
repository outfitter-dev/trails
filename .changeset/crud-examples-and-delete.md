---
'@ontrails/core': minor
'@ontrails/store': minor
'@ontrails/cli': minor
---

Fix the examples, output and flags of the trails that `crud()` and `deriveTrail()` derive.

- **Breaking:** a derived `delete` now answers `{ deleted: boolean }` instead of nothing. `deleted` is false when no record had that ID, which is still not an error. A custom `delete` implementation must return the same shape, and a caller that expected an empty answer must accept an object. `trails compile` reports the changed output as breaking: add a version entry, or accept it with `--force`.
- Derived examples pass `testAll(app)` when the store sets the ID, a timestamp or a version. They compare only the fields a caller can know. A versioned table keeps its create, read, update and list examples.
- When callers choose the ID, the derived `create` example uses an ID that no fixture has.
- A nullable field now has a CLI flag. A flag cannot spell `null`, so pass that with `--input-json` or the positional JSON argument. `Field` reports `nullable`.
