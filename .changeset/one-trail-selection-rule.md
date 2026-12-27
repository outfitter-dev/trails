---
'@ontrails/core': minor
'@ontrails/http': patch
'@ontrails/topography': patch
'@ontrails/warden': patch
'@ontrails/cloudflare': patch
---

Core exports the rules that decide which trails a host runs, for code that builds a host or a surface. `isInternalTrail` checks whether a trail stays off surfaces, `matchesTrailSelection` applies `exclude`, `include` and `intent`, and `shouldIncludeWebhookTrail` decides whether to serve the webhooks of a trail. The HTTP server, the Cloudflare adapter and Warden now use these instead of their own copies, so they cannot disagree. Which trails run has not changed.
