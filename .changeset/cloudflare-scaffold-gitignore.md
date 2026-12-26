---
'@ontrails/cloudflare': patch
'@ontrails/deploy': patch
'@ontrails/trails': patch
---

`trails create --deploy cloudflare` and `trails add deploy cloudflare` now also ignore `.wrangler/`, where `cf dev` keeps its local state, and `.dev.vars*` and `.env*`, where it reads local secrets. `.dev.vars.example` and `.env.example` stay tracked. Run `trails add deploy cloudflare` again to add the lines to an existing app.

The Cloudflare docs have a new guide, Ship on Cloudflare, that takes an app from setup to a checked deploy.
