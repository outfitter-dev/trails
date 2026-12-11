---
'@ontrails/library': patch
---

Enforce `allowedSurfaces` exclusion in `runLibraryResult` so trails excluded from the library surface (such as CLI-only `auth.status`, `auth.logout`, and `auth.login`) reject with `LibraryNotFoundError` (`NotFoundError`) instead of falling through to execution.
