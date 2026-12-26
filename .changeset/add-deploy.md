---
'@ontrails/trails': minor
'@ontrails/cloudflare': minor
'@ontrails/deploy': minor
---

`trails add deploy cloudflare` sets an existing app up for `trails deploy`. It adds the config, Worker entry, test, packages, overlays, `deploy` script and `.gitignore` line that are missing, and keeps what the app already has. A Wrangler project is converted with `cf migrate` first. The MCP surface offers the same command as `trails_add_deploy`.

`DeployScaffold` now names its config file and can describe how to convert a project made for an older tool. The Worker that `cloudflareScaffold` writes lists each trail that needs a permit in `exclude`, instead of serving only trails with `read` intent.
