---
'@ontrails/warden': minor
'@ontrails/source': minor
---

Warden now checks the implementation that a fork entry under `versions` keeps. These rules read each live fork against its own declarations and name it in findings, such as `invite.create@1`: `composes-declarations`, `resource-declarations`, `resource-exists`, `fires-declarations`, `intent-propagation`, `no-throw-in-implementation`, `implementation-returns-result`, `no-throw-in-detour-recover` and `unreachable-detour-shadowing`. An app with versioned trails can see new findings. A trail that only a fork composes no longer counts as unused.

`@ontrails/source` exports `findTrailForks` and `findTrailDefinitionsWithForks` for custom rules.
