---
'@ontrails/topography': minor
'@ontrails/trails': patch
---

Expose per-trail challenge scopes from `trails.lock` `permit` facts through Wayfinder (`wayfind.contract`, `wayfind.describe`, `wayfind.trails`, and derived per-surface `scopesSupported` on `wayfind.surfaces`), deduplicate canonical `permit.scopes` during lock derivation and diffing, and export `deriveTrailChallengeScopes` and `deriveTopoGraphScopesSupported` helpers.
