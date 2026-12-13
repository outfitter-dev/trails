---
'@ontrails/config': minor
'@ontrails/topography': patch
'@ontrails/trails': patch
'@ontrails/warden': patch
---

Add XDG user-scoped private config resolution and atomic owner-only writes. Moving workspace inspection out of the runtime entrypoint is a **breaking change**. Import `readTrailsProjectIdentity` from `@ontrails/config/workspace` instead of `@ontrails/config` and install the `@ontrails/source` peer at the same Trails version. Runtime config users can omit that peer.
