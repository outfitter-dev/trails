---
'@ontrails/store': minor
---

Breaking: the JSON file store throws `ConflictError` when an `upsert` carries an expected `version` and no row with that identity exists, as the Drizzle and D1 stores do. Before, it created the row at version 1. `reconcile()`, which passes a version, can no longer create a missing row either. To create a row, leave `version` out of the `upsert`; this includes entities copied from another table and `version` values returned by a `sync()` `transform`.

`sync()` without a `transform` no longer passes the source row's `version` to the target, so it creates and updates rows in a versioned table on every store. It also leaves fields that only the target has as they are, instead of resetting them to their defaults.

`createStoreAccessorContractCases` checks the missing-row case for every versioned table, so a custom store adapter that creates the row fails its contract tests until it throws `ConflictError`.
