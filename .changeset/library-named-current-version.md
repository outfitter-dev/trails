---
'@ontrails/library': minor
---

Keep a generated package's named methods on the version their types describe. The `createX(options)` factories, in the root and in `/result`, now refuse a `version` option, in the types and when called. Before, a factory took it and its methods returned the older version's output under the current version's types.

**Upgrading:** Run `compile` again to regenerate the package. Where a caller passed `version` to a factory, remove it, or call the older version by trail ID with `call('parcel.quote', input, { version: 1 })` from `/result`. `surface(app, { version })` and `runLibraryResult` are unchanged.
