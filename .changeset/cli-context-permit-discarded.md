---
'@ontrails/cli': minor
'@ontrails/commander': minor
'@ontrails/http': minor
'@ontrails/mcp': patch
'@ontrails/permits': minor
---

Breaking: the CLI no longer takes a permit from `createContext`. The permit is discarded with one warning, and the rest of the context still applies. A CLI host passes its permit or token in the new `launchCredentials` option instead, and `@ontrails/commander` also accepts `assertedKinds`. `auth status` reports that identity with the new source `launch`. A credential presented with no verifier is now an `AuthError` with code `no_permit_resolver` on every surface; the CLI and in-process HTTP routes returned a `ValidationError` before. `@ontrails/permits` exports `withoutSeededPermit`, which surfaces use to drop a seeded permit. See `docs/migration/permit-identity.md`.
