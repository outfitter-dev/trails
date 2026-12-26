---
'@ontrails/cloudflare': minor
'@ontrails/store': patch
---

Stores on D1 now have `insert` and `update`, like SQLite stores from `@ontrails/drizzle`, so a trail that uses them runs on both without a change. `insert` rejects with an `AlreadyExistsError` when the row exists. `update` sets only the given fields, keeps a concurrent change to another field, and answers `null` for a missing row. Both send the store's change signals, and the in-memory mock behaves the same. The trails from `crud()` use them on D1 without a change in your app. A create with an identity that exists now fails with an `AlreadyExistsError`. Before, it replaced the row.
