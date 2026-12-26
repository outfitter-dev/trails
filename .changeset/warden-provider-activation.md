---
'@ontrails/deploy': minor
'@ontrails/warden': minor
---

Warn when an app's deploy provider cannot run one of its activation sources. Warden's `unmaterialized-activation-source` rule now asks each deploy provider in the app's `trailsOverlays`. An app that deploys to Cloudflare gets a warning for a schedule outside UTC, or one that sets a day of the week. Topo-aware rules now receive the app's `overlays` in their context.
